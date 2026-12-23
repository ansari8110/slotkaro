import { availability, type Busy } from '../shared/availability'
import { addDays, localNow, toUtc } from '../shared/time'
import type { Booking, Business, FreeSlot, Service, Staff, TimeOff } from '../shared/types'
import { bookingCode, fail, newId, randomHex } from './util'

type Row = Record<string, unknown>

export function toBusiness(r: Row): Business {
  const { expires_at: _e, created_at: _c, ...rest } = r
  return { ...rest, hours: JSON.parse(r.hours as string), is_demo: !!r.is_demo } as unknown as Business
}

export async function getBusiness(db: D1Database, column: 'id' | 'slug', value: string): Promise<Business> {
  const r = await db
    .prepare(`SELECT * FROM businesses WHERE ${column} = ? AND (expires_at IS NULL OR expires_at > ?)`)
    .bind(value, Date.now())
    .first<Row>()
  return r ? toBusiness(r) : fail(404, 'We could not find this business.')
}

export async function getServices(db: D1Database, businessId: string): Promise<Service[]> {
  const q = db.prepare(
    `SELECT id, name, category, duration, price, active FROM services
     WHERE business_id = ? AND active >= 0 ORDER BY sort, name`,
  )
  return (await q.bind(businessId).all<Service>()).results
}

export async function getStaff(db: D1Database, businessId: string): Promise<Staff[]> {
  const q = db.prepare(
    `SELECT s.id, s.name, s.title, s.hours, s.active, GROUP_CONCAT(ss.service_id) AS service_ids
     FROM staff s LEFT JOIN staff_services ss ON ss.staff_id = s.id
     WHERE s.business_id = ? AND s.active >= 0 GROUP BY s.id ORDER BY s.sort, s.name`,
  )
  const { results } = await q.bind(businessId).all<Row>()
  return results.map((r) => ({
    ...r,
    hours: r.hours ? JSON.parse(r.hours as string) : null,
    service_ids: r.service_ids ? (r.service_ids as string).split(',') : [],
  })) as Staff[]
}

export async function getTimeOff(db: D1Database, businessId: string, from: string): Promise<TimeOff[]> {
  const q = db.prepare(
    `SELECT id, staff_id, date_from, date_to, start_min, end_min, reason FROM time_off
     WHERE business_id = ? AND date_to >= ? ORDER BY date_from, start_min`,
  )
  return (await q.bind(businessId, from).all<TimeOff>()).results
}

export interface FreeQuery {
  service: Service
  /** Leave out to consider everyone who does the service. */
  staffId?: string
  from: string
  days: number
  /** A booking being moved does not block itself. */
  ignoreBooking?: string
  /** Staff at the counter can book right up to the current minute. */
  noNotice?: boolean
}

export async function freeSlots(db: D1Database, b: Business, q: FreeQuery): Promise<Record<string, FreeSlot[]>> {
  const [staff, timeOff, busy] = await Promise.all([
    getStaff(db, b.id),
    getTimeOff(db, b.id, q.from),
    db
      .prepare(
        `SELECT staff_id, date, start_min, block_end FROM bookings
         WHERE business_id = ? AND date BETWEEN ? AND ? AND status != 'cancelled' AND id != ?`,
      )
      .bind(b.id, q.from, addDays(q.from, q.days - 1), q.ignoreBooking ?? '')
      .all<Busy>(),
  ])
  return availability({
    from: q.from,
    days: q.days,
    duration: q.service.duration,
    buffer: b.buffer,
    step: b.slot_step,
    now: localNow(b.tz),
    minNotice: q.noNotice ? 0 : b.min_notice,
    maxDays: q.noNotice ? 365 : b.max_days,
    businessHours: b.hours,
    staff: staff.filter(
      (s) => s.active === 1 && s.service_ids.includes(q.service.id) && (!q.staffId || s.id === q.staffId),
    ),
    timeOff,
    busy: busy.results,
  })
}

/** Orders people by how few appointments they have that day, so "anyone" shares work evenly. */
export async function leastBusyFirst(db: D1Database, ids: string[], date: string): Promise<string[]> {
  if (ids.length < 2) return ids
  const { results } = await db
    .prepare(
      `SELECT staff_id, COUNT(*) AS n FROM bookings WHERE date = ? AND status != 'cancelled'
       AND staff_id IN (SELECT value FROM json_each(?)) GROUP BY staff_id`,
    )
    .bind(date, JSON.stringify(ids))
    .all<{ staff_id: string; n: number }>()
  const load = new Map(results.map((r) => [r.staff_id, r.n]))
  return [...ids].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))
}

const CLASH = `SELECT 1 FROM bookings x WHERE x.staff_id = ? AND x.date = ? AND x.status != 'cancelled'
  AND x.start_min < ? AND x.block_end > ? AND x.id != ?`

export interface NewBooking {
  business: Business
  service: Service
  staffId: string
  date: string
  start: number
  name: string
  phone: string
  email: string
  note: string
  source: 'online' | 'counter'
}

/** Saves the booking, or returns null when someone else just took the time. */
export async function insertBooking(db: D1Database, n: NewBooking): Promise<Booking | null> {
  const now = Date.now()
  // An existing customer record is left alone: whoever types a phone number must not change it.
  await db
    .prepare(
      `INSERT INTO customers (id, business_id, name, phone, email, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (business_id, phone) DO NOTHING`,
    )
    .bind(newId(), n.business.id, n.name, n.phone, n.email, now)
    .run()

  const id = newId()
  const end = n.start + n.service.duration
  const blockEnd = end + n.business.buffer
  // The clash check and the insert are one statement, so two people can never get the same time.
  const r = await db
    .prepare(
      `INSERT INTO bookings (id, business_id, code, token, service_id, service_name, staff_id, customer_id,
         cust_name, cust_phone, cust_email, price, date, start_min, end_min, block_end, start_utc, source, note, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, (SELECT id FROM customers WHERE business_id = ? AND phone = ?),
         ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (${CLASH})`,
    )
    .bind(
      id, n.business.id, bookingCode(), randomHex(16), n.service.id, n.service.name, n.staffId, n.business.id, n.phone,
      n.name, n.phone, n.email, n.service.price, n.date, n.start, end, blockEnd,
      toUtc(n.date, n.start, n.business.tz), n.source, n.note, now,
      n.staffId, n.date, blockEnd, n.start, id,
    )
    .run()
  return r.meta.changes ? getBooking(db, 'id', id) : null
}

/** Moves a booking to a new time. Returns false when the time is taken. */
export async function moveBooking(
  db: D1Database, b: Business, k: Booking, staffId: string, date: string, start: number,
): Promise<boolean> {
  const end = start + (k.end_min - k.start_min)
  const r = await db
    .prepare(
      `UPDATE bookings SET staff_id = ?, date = ?, start_min = ?, end_min = ?, block_end = ?, start_utc = ?,
         reminded_at = NULL
       WHERE id = ? AND status = 'confirmed' AND NOT EXISTS (${CLASH})`,
    )
    .bind(staffId, date, start, end, end + b.buffer, toUtc(date, start, b.tz), k.id,
      staffId, date, end + b.buffer, start, k.id)
    .run()
  return r.meta.changes > 0
}

export const BOOKING_COLUMNS = `b.id, b.code, b.token, b.service_id, b.service_name, b.staff_id,
  COALESCE(s.name, '') AS staff_name, b.customer_id, b.cust_name, b.cust_phone, b.cust_email, b.price, b.date,
  b.start_min, b.end_min, b.start_utc, b.status, b.source, b.note, b.reminded_at, b.created_at`

export async function getBooking(
  db: D1Database, column: 'id' | 'token', value: string, businessId?: string,
): Promise<Booking & { business_id: string }> {
  const r = await db
    .prepare(
      `SELECT ${BOOKING_COLUMNS}, b.business_id FROM bookings b LEFT JOIN staff s ON s.id = b.staff_id
       WHERE b.${column} = ?1 AND (?2 IS NULL OR b.business_id = ?2)`,
    )
    .bind(value, businessId ?? null)
    .first<Booking & { business_id: string }>()
  return r ?? fail(404, 'We could not find this booking.')
}
