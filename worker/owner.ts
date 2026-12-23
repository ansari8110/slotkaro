import { Hono } from 'hono'
import { z } from 'zod'
import { addDays, isDate, localNow } from '../shared/time'
import type { Booking, Customer } from '../shared/types'
import {
  BOOKING_COLUMNS, freeSlots, getBooking, getBusiness, getServices, getStaff, getTimeOff, insertBooking, moveBooking,
} from './bookings'
import { signedIn } from './auth'
import { mailCustomer, mailOn } from './mail'
import { dateField, minuteField } from './public'
import { type App, body, type Ctx, fail, later, newId, normalPhone } from './util'

/** Everything here is for the signed-in owner. Each query is limited to their own business id. */
export const ownerApi = new Hono<App>()
ownerApi.use(signedIn)

const TAKEN = 'This person already has a booking at that time.'
const id = z.string().min(1).max(40)
const window = z.tuple([z.int().min(0).max(1440), z.int().min(0).max(1440)]).refine(([a, b]) => a < b, 'must close after it opens')
const hours = z
  .array(z.array(window).max(4).refine((w) => w.every((x, i) => !i || x[0] >= w[i - 1][1]), 'has times that overlap'))
  .length(7)

ownerApi.get('/me', async (c) => {
  const db = c.env.DB
  const b = await getBusiness(db, 'id', c.get('businessId'))
  const now = localNow(b.tz)
  const [user, services, staff, timeOff] = await Promise.all([
    db.prepare('SELECT name, email FROM users WHERE id = ?').bind(c.get('userId')).first(),
    getServices(db, b.id),
    getStaff(db, b.id),
    getTimeOff(db, b.id, addDays(now.date, -60)),
  ])
  return c.json({ user, business: b, services, staff, time_off: timeOff, today: now.date, mail: mailOn(c.env) })
})

ownerApi.patch('/business', async (c) => {
  const q = await body(c, z.object({
    name: z.string().trim().min(2).max(80),
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'can use small letters, numbers and single dashes').min(3).max(50),
    phone: z.string().trim().max(25),
    address: z.string().trim().max(200),
    about: z.string().trim().max(400),
    accent: z.string().regex(/^#[0-9a-f]{6}$/i),
    currency: z.enum(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD']),
    country_code: z.string().regex(/^\d{1,4}$/, 'must be 1 to 4 digits'),
    hours,
    slot_step: z.union([z.literal(10), z.literal(15), z.literal(20), z.literal(30), z.literal(60)]),
    min_notice: z.int().min(0).max(10_080),
    max_days: z.int().min(1).max(180),
    cancel_hours: z.int().min(0).max(168),
    buffer: z.int().min(0).max(120),
  }).partial())
  const fields = Object.entries(q)
  if (!fields.length) fail(400, 'Nothing to change.')
  if (q.slug) {
    const other = await c.env.DB.prepare('SELECT 1 FROM businesses WHERE slug = ? AND id != ?').bind(q.slug, c.get('businessId')).first()
    if (other) fail(409, 'That link is already used. Please try another one.')
  }
  // Column names come from the schema above, never from the request.
  await c.env.DB.prepare(`UPDATE businesses SET ${fields.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .bind(...fields.map(([, v]) => (typeof v === 'object' ? JSON.stringify(v) : v)), c.get('businessId'))
    .run()
  return c.json(await getBusiness(c.env.DB, 'id', c.get('businessId')))
})

// Services

const serviceForm = z.object({
  name: z.string().trim().min(2).max(80),
  category: z.string().trim().max(40).default(''),
  duration: z.int().min(5).max(600),
  price: z.int().min(0).max(10_000_000),
  active: z.int().min(0).max(1).default(1),
})

ownerApi.post('/services', async (c) => {
  const q = await body(c, serviceForm)
  const db = c.env.DB
  const sid = newId()
  const count = await db.prepare('SELECT COUNT(*) AS n FROM services WHERE business_id = ? AND active >= 0').bind(c.get('businessId')).first<{ n: number }>()
  if (count!.n >= 100) fail(409, 'You can have up to 100 services.')
  await db.batch([
    db.prepare('INSERT INTO services (id, business_id, name, category, duration, price, active, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(sid, c.get('businessId'), q.name, q.category, q.duration, q.price, q.active, count!.n),
    // Everyone can do a new service until the owner says otherwise. If not, it would have no free times.
    db.prepare('INSERT INTO staff_services (staff_id, service_id) SELECT id, ? FROM staff WHERE business_id = ? AND active >= 0')
      .bind(sid, c.get('businessId')),
  ])
  return c.json({ id: sid }, 201)
})

ownerApi.put('/services/:id', async (c) => {
  const q = await body(c, serviceForm)
  const r = await c.env.DB.prepare('UPDATE services SET name = ?, category = ?, duration = ?, price = ?, active = ? WHERE id = ? AND business_id = ?')
    .bind(q.name, q.category, q.duration, q.price, q.active, c.req.param('id'), c.get('businessId')).run()
  if (!r.meta.changes) fail(404, 'We could not find this service.')
  return c.json({ ok: true })
})

// Removed services and staff stay in the table (active = -1), because old bookings point to them.
ownerApi.delete('/services/:id', (c) => remove(c, 'services'))
ownerApi.delete('/staff/:id', (c) => remove(c, 'staff'))

async function remove(c: Ctx, table: 'services' | 'staff') {
  const r = await c.env.DB.prepare(`UPDATE ${table} SET active = -1 WHERE id = ? AND business_id = ?`)
    .bind(c.req.param('id')!, c.get('businessId')).run()
  if (!r.meta.changes) fail(404, 'Already removed.')
  return c.json({ ok: true })
}

// Staff

const staffForm = z.object({
  name: z.string().trim().min(2).max(80),
  title: z.string().trim().max(60).default(''),
  hours: hours.nullable().default(null),
  active: z.int().min(0).max(1).default(1),
  service_ids: z.array(id).max(100).default([]),
})

ownerApi.post('/staff', async (c) => {
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM staff WHERE business_id = ? AND active >= 0').bind(c.get('businessId')).first<{ n: number }>()
  if (count!.n >= 50) fail(409, 'You can have up to 50 team members.')
  return saveStaff(c, newId(), true)
})

ownerApi.put('/staff/:id', async (c) => {
  await ownStaff(c, c.req.param('id'))
  return saveStaff(c, c.req.param('id'), false)
})

async function saveStaff(c: Ctx, sid: string, isNew: boolean) {
  const q = await body(c, staffForm)
  const db = c.env.DB
  const h = q.hours && JSON.stringify(q.hours)
  await db.batch([
    isNew
      ? db.prepare('INSERT INTO staff (name, title, hours, active, id, business_id) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(q.name, q.title, h, q.active, sid, c.get('businessId'))
      : db.prepare('UPDATE staff SET name = ?, title = ?, hours = ?, active = ? WHERE id = ? AND business_id = ?')
          .bind(q.name, q.title, h, q.active, sid, c.get('businessId')),
    db.prepare('DELETE FROM staff_services WHERE staff_id = ?').bind(sid),
    db.prepare(
      `INSERT INTO staff_services (staff_id, service_id)
       SELECT ?, id FROM services WHERE business_id = ? AND id IN (SELECT value FROM json_each(?))`,
    ).bind(sid, c.get('businessId'), JSON.stringify(q.service_ids)),
  ])
  return c.json({ id: sid }, isNew ? 201 : 200)
}

async function ownStaff(c: Ctx, sid: string) {
  const r = await c.env.DB.prepare('SELECT 1 FROM staff WHERE id = ? AND business_id = ? AND active >= 0').bind(sid, c.get('businessId')).first()
  if (!r) fail(404, 'We could not find this team member.')
}

// Holidays, leave and breaks

ownerApi.post('/time-off', async (c) => {
  const q = await body(c, z.object({
    staff_id: id.nullable(),
    date_from: dateField,
    date_to: dateField,
    start_min: z.int().min(0).max(1440).default(0),
    end_min: z.int().min(0).max(1440).default(1440),
    reason: z.string().trim().max(80).default(''),
  }))
  if (q.date_to < q.date_from) fail(400, 'The last day must be on or after the first day.')
  if (q.end_min <= q.start_min) fail(400, 'The end time must be after the start time.')
  if (q.staff_id) await ownStaff(c, q.staff_id)
  const db = c.env.DB
  const oid = newId()
  await db.prepare('INSERT INTO time_off (id, business_id, staff_id, date_from, date_to, start_min, end_min, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(oid, c.get('businessId'), q.staff_id, q.date_from, q.date_to, q.start_min, q.end_min, q.reason).run()
  const clash = await db.prepare(
    `SELECT COUNT(*) AS n FROM bookings WHERE business_id = ?1 AND status = 'confirmed' AND date BETWEEN ?2 AND ?3
     AND start_min < ?5 AND end_min > ?4 AND (?6 IS NULL OR staff_id = ?6) AND start_utc > ?7`,
  ).bind(c.get('businessId'), q.date_from, q.date_to, q.start_min, q.end_min, q.staff_id, Date.now()).first<{ n: number }>()
  return c.json({ id: oid, clashes: clash!.n }, 201)
})

ownerApi.delete('/time-off/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM time_off WHERE id = ? AND business_id = ?').bind(c.req.param('id'), c.get('businessId')).run()
  return c.json({ ok: true })
})

// Bookings

function range(c: Ctx, maxDays: number): [string, string] {
  const from = c.req.query('from') ?? ''
  const to = c.req.query('to') ?? from
  if (!isDate(from) || !isDate(to) || to < from) fail(400, 'Those dates are not valid.')
  if (to > addDays(from, maxDays)) fail(400, `Please pick at most ${maxDays} days.`)
  return [from, to]
}

ownerApi.get('/bookings', async (c) => {
  const [from, to] = range(c, 366)
  const { results } = await c.env.DB.prepare(
    `SELECT ${BOOKING_COLUMNS} FROM bookings b LEFT JOIN staff s ON s.id = b.staff_id
     WHERE b.business_id = ? AND b.date BETWEEN ? AND ? ORDER BY b.date, b.start_min LIMIT 5000`,
  ).bind(c.get('businessId'), from, to).all<Booking>()
  return c.json(results)
})

ownerApi.get('/slots', async (c) => {
  const b = await getBusiness(c.env.DB, 'id', c.get('businessId'))
  const [from] = range(c, 0)
  const service = (await getServices(c.env.DB, b.id)).find((s) => s.id === c.req.query('service'))
  if (!service) return fail(404, 'We could not find this service.')
  const free = await freeSlots(c.env.DB, b, {
    service, from, days: 1, noNotice: true, staffId: c.req.query('staff') || undefined, ignoreBooking: c.req.query('ignore'),
  })
  return c.json(free[from])
})

ownerApi.post('/bookings', async (c) => {
  const db = c.env.DB
  const b = await getBusiness(db, 'id', c.get('businessId'))
  const q = await body(c, z.object({
    service: id, staff: id, date: dateField, start: minuteField,
    name: z.string().trim().min(2).max(80),
    phone: z.string().max(25),
    email: z.union([z.literal(''), z.email().max(120)]).default(''),
    note: z.string().trim().max(500).default(''),
  }))
  const phone = normalPhone(q.phone, b.country_code) ?? fail(400, 'Please check the phone number.')
  await ownStaff(c, q.staff)
  const service = (await getServices(db, b.id)).find((s) => s.id === q.service)
  if (!service) return fail(404, 'We could not find this service.')
  if (q.start + service.duration > 1440) fail(400, 'The appointment must end before midnight.')
  const k = await insertBooking(db, { ...q, business: b, service, staffId: q.staff, phone, source: 'counter' })
  if (!k) return fail(409, TAKEN)
  if (k.start_utc > Date.now()) await later(c, mailCustomer(c.env, new URL(c.req.url).origin, b, k, 'confirmed'))
  return c.json(k, 201)
})

ownerApi.patch('/bookings/:id', async (c) => {
  const db = c.env.DB
  const q = await body(c, z.object({
    status: z.enum(['confirmed', 'done', 'no_show', 'cancelled']).optional(),
    note: z.string().trim().max(500).optional(),
    reminded: z.boolean().optional(),
    move: z.object({ staff: id, date: dateField, start: minuteField }).optional(),
  }))
  const b = await getBusiness(db, 'id', c.get('businessId'))
  const k = await getBooking(db, 'id', c.req.param('id'), b.id)
  const origin = new URL(c.req.url).origin

  if (q.move) {
    await ownStaff(c, q.move.staff)
    if (k.status !== 'confirmed') fail(409, 'Only a confirmed booking can be moved.')
    if (q.move.start + k.end_min - k.start_min > 1440) fail(400, 'The appointment must end before midnight.')
    if (!(await moveBooking(db, b, k, q.move.staff, q.move.date, q.move.start))) fail(409, TAKEN)
    await later(c, mailCustomer(c.env, origin, b, await getBooking(db, 'id', k.id), 'moved'))
  }
  if (q.status && q.status !== k.status) {
    // Bringing back a cancelled booking needs its time to still be free.
    const r = await db.prepare(
      `UPDATE bookings SET status = ?1 WHERE id = ?2 AND (status != 'cancelled' OR NOT EXISTS (
         SELECT 1 FROM bookings x WHERE x.staff_id = bookings.staff_id AND x.date = bookings.date AND x.id != bookings.id
         AND x.status != 'cancelled' AND x.start_min < bookings.block_end AND x.block_end > bookings.start_min))`,
    ).bind(q.status, k.id).run()
    if (!r.meta.changes) fail(409, 'That time now has another booking.')
    if (q.status === 'cancelled' && k.start_utc > Date.now()) await later(c, mailCustomer(c.env, origin, b, k, 'cancelled'))
  }
  if (q.note !== undefined) await db.prepare('UPDATE bookings SET note = ? WHERE id = ?').bind(q.note, k.id).run()
  if (q.reminded !== undefined)
    await db.prepare('UPDATE bookings SET reminded_at = ? WHERE id = ?').bind(q.reminded ? Date.now() : null, k.id).run()
  return c.json(await getBooking(db, 'id', k.id))
})

// Customers

ownerApi.get('/customers', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.phone, c.email, c.notes,
       COUNT(CASE WHEN b.status = 'done' THEN 1 END) AS visits,
       COUNT(CASE WHEN b.status = 'no_show' THEN 1 END) AS no_shows,
       COALESCE(SUM(CASE WHEN b.status = 'done' THEN b.price END), 0) AS spent,
       MAX(CASE WHEN b.status != 'cancelled' THEN b.date END) AS last_date
     FROM customers c LEFT JOIN bookings b ON b.customer_id = c.id
     WHERE c.business_id = ? GROUP BY c.id ORDER BY last_date DESC LIMIT 2000`,
  ).bind(c.get('businessId')).all<Customer>()
  return c.json(results)
})

ownerApi.get('/customers/:id/bookings', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${BOOKING_COLUMNS} FROM bookings b LEFT JOIN staff s ON s.id = b.staff_id
     WHERE b.business_id = ? AND b.customer_id = ? ORDER BY b.start_utc DESC LIMIT 100`,
  ).bind(c.get('businessId'), c.req.param('id')).all<Booking>()
  return c.json(results)
})

ownerApi.put('/customers/:id', async (c) => {
  const q = await body(c, z.object({
    name: z.string().trim().min(2).max(80),
    email: z.union([z.literal(''), z.email().max(120)]).default(''),
    notes: z.string().trim().max(1000).default(''),
  }))
  const r = await c.env.DB.prepare('UPDATE customers SET name = ?, email = ?, notes = ? WHERE id = ? AND business_id = ?')
    .bind(q.name, q.email, q.notes, c.req.param('id'), c.get('businessId')).run()
  if (!r.meta.changes) fail(404, 'We could not find this customer.')
  return c.json({ ok: true })
})

/** Deletes the whole account. Everything else goes with the business row (ON DELETE CASCADE). */
ownerApi.post('/delete-account', async (c) => {
  const q = await body(c, z.object({ confirm: z.string() }))
  const b = await getBusiness(c.env.DB, 'id', c.get('businessId'))
  if (q.confirm.trim() !== b.name) fail(400, 'Type the business name exactly to delete the account.')
  await c.env.DB.prepare('DELETE FROM businesses WHERE id = ?').bind(b.id).run()
  return c.json({ ok: true })
})
