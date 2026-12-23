import { Hono } from 'hono'
import { z } from 'zod'
import { isDate, localNow } from '../shared/time'
import type { Booking, Business } from '../shared/types'
import {
  freeSlots, getBooking, getBusiness, getServices, getStaff, insertBooking, leastBusyFirst, moveBooking,
} from './bookings'
import { mailCustomer, mailOwner } from './mail'
import { type App, body, fail, HOUR, later, limit, normalPhone } from './util'

export const publicApi = new Hono<App>()

const TAKEN = 'That time was just taken. Please pick another one.'
export const dateField = z.string().refine(isDate, 'is not a valid date')
export const minuteField = z.int().min(0).max(1439)

/** What a visitor may know about a business. */
const shopWindow = ({ id: _i, buffer: _b, slot_step: _s, min_notice: _m, ...rest }: Business) => rest

/** What the holder of a booking link may see. */
function ticket(k: Booking, b: Business) {
  return {
    code: k.code, token: k.token, service_id: k.service_id, service_name: k.service_name,
    staff_id: k.staff_id, staff_name: k.staff_name, cust_name: k.cust_name, price: k.price, date: k.date,
    start_min: k.start_min, end_min: k.end_min, start_utc: k.start_utc, status: k.status,
    can_change: k.status === 'confirmed' && k.start_utc - Date.now() > b.cancel_hours * HOUR,
    business: shopWindow(b),
  }
}

publicApi.get('/p/:slug', async (c) => {
  const b = await getBusiness(c.env.DB, 'slug', c.req.param('slug'))
  const [services, staff] = await Promise.all([getServices(c.env.DB, b.id), getStaff(c.env.DB, b.id)])
  const people = staff.filter((s) => s.active === 1)
  return c.json({
    business: shopWindow(b),
    today: localNow(b.tz).date,
    // A service nobody can do would lead to an empty calendar, so it is not offered.
    services: services.filter((s) => s.active === 1 && people.some((p) => p.service_ids.includes(s.id))),
    staff: people.map(({ id, name, title, service_ids }) => ({ id, name, title, service_ids })),
  })
})

publicApi.get('/p/:slug/slots', async (c) => {
  const b = await getBusiness(c.env.DB, 'slug', c.req.param('slug'))
  const from = c.req.query('from') ?? localNow(b.tz).date
  if (!isDate(from)) fail(400, 'That date is not valid.')
  const service = (await getServices(c.env.DB, b.id)).find((s) => s.id === c.req.query('service') && s.active === 1)
  if (!service) return fail(404, 'This service is not available.')
  return c.json(await freeSlots(c.env.DB, b, { service, staffId: c.req.query('staff') || undefined, from, days: 14 }))
})

publicApi.post('/p/:slug/book', async (c) => {
  const db = c.env.DB
  const b = await getBusiness(db, 'slug', c.req.param('slug'))
  const q = await body(c, z.object({
    service: z.string(),
    staff: z.string().nullish(),
    date: dateField,
    start: minuteField,
    name: z.string().trim().min(2).max(80),
    phone: z.string().max(25),
    email: z.union([z.literal(''), z.email().max(120)]).default(''),
    note: z.string().trim().max(500).default(''),
    website: z.string().default(''),
  }))
  if (q.website) fail(400, 'Could not save the booking.') // hidden field that only bots fill in
  await limit(c, 'book', 12, HOUR)

  const phone = normalPhone(q.phone, b.country_code) ?? fail(400, 'Please check the phone number.')
  const service = (await getServices(db, b.id)).find((s) => s.id === q.service && s.active === 1)
  if (!service) return fail(404, 'This service is not available.')

  const open = await db
    .prepare(`SELECT COUNT(*) AS n FROM bookings WHERE business_id = ? AND cust_phone = ? AND status = 'confirmed' AND start_utc > ?`)
    .bind(b.id, phone, Date.now())
    .first<{ n: number }>()
  if (open!.n >= 5) fail(409, 'This phone number already has 5 upcoming bookings. Please call us to add more.')

  const free = await freeSlots(db, b, { service, staffId: q.staff || undefined, from: q.date, days: 1 })
  const slot = free[q.date].find((s) => s.start === q.start)
  if (!slot) return fail(409, TAKEN)

  for (const staffId of await leastBusyFirst(db, slot.staff, q.date)) {
    const k = await insertBooking(db, {
      business: b, service, staffId, date: q.date, start: q.start,
      name: q.name, phone, email: q.email, note: q.note, source: 'online',
    })
    if (!k) continue
    const origin = new URL(c.req.url).origin
    await later(c, Promise.all([mailCustomer(c.env, origin, b, k, 'confirmed'), mailOwner(c.env, origin, b, k, 'New booking')]))
    return c.json(ticket(k, b), 201)
  }
  return fail(409, TAKEN)
})

publicApi.get('/m/:token', async (c) => {
  const k = await getBooking(c.env.DB, 'token', c.req.param('token'))
  return c.json(ticket(k, await getBusiness(c.env.DB, 'id', k.business_id)))
})

publicApi.get('/m/:token/slots', async (c) => {
  const k = await getBooking(c.env.DB, 'token', c.req.param('token'))
  const b = await getBusiness(c.env.DB, 'id', k.business_id)
  const from = c.req.query('from') ?? localNow(b.tz).date
  if (!isDate(from)) fail(400, 'That date is not valid.')
  return c.json(await freeSlots(c.env.DB, b, { ...sameVisit(k), from, days: 14 }))
})

publicApi.post('/m/:token/cancel', async (c) => {
  const { k, b } = await changeable(c.env.DB, c.req.param('token'))
  await c.env.DB.prepare(`UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'confirmed'`).bind(k.id).run()
  const origin = new URL(c.req.url).origin
  await later(c, Promise.all([mailCustomer(c.env, origin, b, k, 'cancelled'), mailOwner(c.env, origin, b, k, 'Cancelled')]))
  return c.json(ticket({ ...k, status: 'cancelled' }, b))
})

publicApi.post('/m/:token/move', async (c) => {
  await limit(c, 'move', 20, HOUR)
  const { k, b } = await changeable(c.env.DB, c.req.param('token'))
  const q = await body(c, z.object({ date: dateField, start: minuteField }))
  const free = await freeSlots(c.env.DB, b, { ...sameVisit(k), from: q.date, days: 1 })
  if (!free[q.date].some((s) => s.start === q.start)) fail(409, TAKEN)
  if (!(await moveBooking(c.env.DB, b, k, k.staff_id, q.date, q.start))) fail(409, TAKEN)
  const moved = await getBooking(c.env.DB, 'id', k.id)
  const origin = new URL(c.req.url).origin
  await later(c, Promise.all([mailCustomer(c.env, origin, b, moved, 'moved'), mailOwner(c.env, origin, b, moved, 'Moved')]))
  return c.json(ticket(moved, b))
})

/** Moving keeps the person and the length that were booked, even if the service has changed since. */
const sameVisit = (k: Booking) => ({
  service: { id: k.service_id, name: k.service_name, category: '', price: k.price, active: 1, duration: k.end_min - k.start_min },
  staffId: k.staff_id,
  ignoreBooking: k.id,
})

async function changeable(db: D1Database, token: string) {
  const k = await getBooking(db, 'token', token)
  const b = await getBusiness(db, 'id', k.business_id)
  if (k.status !== 'confirmed') fail(409, 'This booking can no longer be changed.')
  if (k.start_utc - Date.now() <= b.cancel_hours * HOUR) fail(409, 'It is too late to change this online. Please call us.')
  return { k, b }
}
