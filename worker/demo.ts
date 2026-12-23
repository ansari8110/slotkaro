import { Hono } from 'hono'
import { addDays, localNow, toUtc, weekday } from '../shared/time'
import type { WeekHours } from '../shared/types'
import { startSession } from './auth'
import { type App, bookingCode, DAY, HOUR, limit, newId, randomHex } from './util'

export const demoApi = new Hono<App>()

const TZ = 'Asia/Kolkata'
const h = (from: number, to: number): [number, number][] => [[from * 60, to * 60]]
const HOURS: WeekHours = [h(10, 18), h(10, 20), h(10, 20), h(10, 20), h(10, 20), h(10, 20), h(10, 20)]

const SERVICES: [string, string, number, number][] = [
  ['Haircut and styling', 'Hair', 45, 450],
  ['Hair colour', 'Hair', 120, 2800],
  ['Hair spa', 'Hair', 60, 1100],
  ['Facial', 'Skin', 60, 1300],
  ['Threading', 'Skin', 15, 80],
  ['Manicure and pedicure', 'Nails', 75, 950],
  ['Party makeup', 'Makeup', 90, 3500],
]
const STAFF: [string, string, number[]][] = [
  ['Meera', 'Senior stylist', [0, 1, 2, 6]],
  ['Kabir', 'Hair stylist', [0, 1, 2]],
  ['Zoya', 'Skin and nails', [3, 4, 5, 6]],
]
const PEOPLE = [
  'Aarti Sharma', 'Rohan Mehta', 'Sana Khan', 'Priya Nair', 'Vikram Singh', 'Neha Gupta', 'Imran Ali', 'Kavya Reddy',
  'Anjali Verma', 'Dev Patel', 'Fatima Shaikh', 'Ishaan Joshi', 'Pooja Rathore', 'Arjun Das', 'Ritu Malhotra', 'Simran Kaur',
]

/** Makes a private sample salon for one visitor. It is removed after a day. */
demoApi.post('/', async (c) => {
  await limit(c, 'demo', 6, HOUR)
  await limit(c, 'demo-all', 300, DAY, 'everyone')
  const db = c.env.DB
  const now = Date.now()
  const today = localNow(TZ, now)
  const [businessId, userId] = [newId(), newId()]
  const services = SERVICES.map((s) => ({ id: newId(), name: s[0], category: s[1], duration: s[2], price: s[3] }))
  const staff = STAFF.map(([name, title, can]) => ({ id: newId(), name, title, can: can.map((i) => services[i]) }))
  // Numbers starting with 00000 are not real phone numbers.
  const people = PEOPLE.map((name, i) => ({ id: newId(), name, phone: `9100000${String(10_000 + i * 371)}` }))

  const bookings: (string | number)[][] = []
  const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]
  for (let offset = -29; offset <= 6; offset++) {
    const date = addDays(today.date, offset)
    const [open, close] = HOURS[weekday(date)][0]
    const fill = offset <= 1 ? 0.62 : 0.62 - offset * 0.07
    const seenToday = new Set<string>()
    for (const person of staff) {
      let t = open
      while (t < close) {
        const s = pick(person.can)
        const end = t + s.duration
        if (end > close) break
        if (Math.random() < fill) {
          const past = offset < 0 || (offset === 0 && end <= today.min)
          const r = Math.random()
          const status = past ? (r < 0.07 ? 'no_show' : r < 0.13 ? 'cancelled' : 'done') : 'confirmed'
          // One visit per person per day, so nobody is in two chairs at once.
          const left = people.filter((p) => !seenToday.has(p.id))
          if (!left.length) break
          const who = pick(left)
          seenToday.add(who.id)
          const start = toUtc(date, t, TZ)
          bookings.push([
            newId(), bookingCode(), randomHex(16), s.id, s.name, person.id, who.id, who.name, who.phone, s.price,
            date, t, end, start, status, Math.random() < 0.7 ? 'online' : 'counter', Math.min(now, start) - DAY,
          ])
          t = end
        } else t += 45
      }
    }
  }

  await db.batch([
    db.prepare(
      `INSERT INTO businesses (id, slug, name, kind, phone, address, about, hours, is_demo, expires_at, created_at)
       VALUES (?, ?, 'Gulmohar Salon', 'salon', '+91 00000 12345', '12 Sample Road, C-Scheme, Jaipur',
         'Hair, skin and nails by people who listen first. This is a sample salon, so nothing you book here is real.', ?, 1, ?, ?)`,
    ).bind(businessId, `demo-${randomHex(4)}`, JSON.stringify(HOURS), now + DAY, now),
    // No password can match an empty hash, so the only way in is the session made below.
    db.prepare(`INSERT INTO users (id, email, name, salt, hash, business_id, created_at) VALUES (?, ?, 'Meera', '', '', ?, ?)`)
      .bind(userId, `${userId}@demo.invalid`, businessId, now),
    db.prepare(
      `INSERT INTO services (id, business_id, name, category, duration, price, sort)
       SELECT value->>0, ?, value->>1, value->>2, value->>3, value->>4, key FROM json_each(?)`,
    ).bind(businessId, JSON.stringify(services.map((s) => [s.id, s.name, s.category, s.duration, s.price]))),
    db.prepare(
      'INSERT INTO staff (id, business_id, name, title, sort) SELECT value->>0, ?, value->>1, value->>2, key FROM json_each(?)',
    ).bind(businessId, JSON.stringify(staff.map((s) => [s.id, s.name, s.title]))),
    db.prepare('INSERT INTO staff_services (staff_id, service_id) SELECT value->>0, value->>1 FROM json_each(?)')
      .bind(JSON.stringify(staff.flatMap((p) => p.can.map((s) => [p.id, s.id])))),
    db.prepare(
      'INSERT INTO customers (id, business_id, name, phone, created_at) SELECT value->>0, ?, value->>1, value->>2, ? FROM json_each(?)',
    ).bind(businessId, now, JSON.stringify(people.map((p) => [p.id, p.name, p.phone]))),
    db.prepare(
      `INSERT INTO bookings (business_id, id, code, token, service_id, service_name, staff_id, customer_id, cust_name, cust_phone,
         price, date, start_min, end_min, block_end, start_utc, status, source, created_at)
       SELECT ?, value->>0, value->>1, value->>2, value->>3, value->>4, value->>5, value->>6, value->>7, value->>8,
         value->>9, value->>10, value->>11, value->>12, value->>12, value->>13, value->>14, value->>15, value->>16
       FROM json_each(?)`,
    ).bind(businessId, JSON.stringify(bookings)),
  ])
  await startSession(c, userId, DAY)
  return c.json({ ok: true }, 201)
})
