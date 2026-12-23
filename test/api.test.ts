import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { addDays } from '../shared/time'
import type { Booking, FreeSlot } from '../shared/types'
import { app } from '../worker/app'
import { sendDueReminders } from '../worker/mail'
import { DAY, type Env, HOUR } from '../worker/util'
import worker from '../worker/index'

/** Runs the real API against a real, empty, in-memory D1 database. */
let env: Env
let dispose: () => Promise<void>
let ip = 0

beforeAll(async () => {
  const p = await getPlatformProxy<{ DB: D1Database }>({ persist: false })
  env = { DB: p.env.DB }
  dispose = p.dispose
})
afterAll(() => dispose())

class Client {
  cookie = ''
  ip = `10.0.0.${++ip}`
  async call<T = any>(method: string, path: string, data?: unknown, headers: Record<string, string> = {}) {
    const res = await app.request(`https://test.local/api${path}`, {
      method,
      body: data === undefined ? undefined : JSON.stringify(data),
      headers: { 'Content-Type': 'application/json', Cookie: this.cookie, 'CF-Connecting-IP': this.ip, ...headers },
    }, env)
    const set = res.headers.get('Set-Cookie')
    if (set) this.cookie = set.split(';')[0]
    return { status: res.status, body: (await res.json()) as T }
  }
}

const key = (c: string) => c.repeat(64)
async function owner(name: string) {
  const c = new Client()
  const email = `${name.toLowerCase().replace(/\W/g, '')}@example.com`
  const r = await c.call('POST', '/auth/signup', { owner: 'Test Owner', email, key: key('a'), business: name, kind: 'salon' })
  expect(r.status).toBe(201)
  const me = (await c.call('GET', '/app/me')).body
  const all = Array.from({ length: 7 }, () => [[540, 1200]])
  await c.call('PATCH', '/app/business', { hours: all })
  return { c, email, me, slug: me.business.slug as string, service: me.services[0].id as string, staff: me.staff[0].id as string }
}
const guest = (x: { service: string }, date: string, start: number, phone = '9876500001') =>
  ({ service: x.service, date, start, name: 'Asha Rao', phone })

describe('accounts', () => {
  it('signs up, signs out and signs in', async () => {
    const o = await owner('Login Salon')
    expect((await new Client().call('GET', '/app/me')).status).toBe(401)
    await o.c.call('POST', '/auth/logout')
    expect((await o.c.call('GET', '/app/me')).status).toBe(401)
    expect((await o.c.call('POST', '/auth/login', { email: o.email, key: key('b') })).status).toBe(401)
    expect((await o.c.call('POST', '/auth/login', { email: o.email.toUpperCase(), key: key('a') })).status).toBe(200)
    expect((await o.c.call('GET', '/app/me')).status).toBe(200)
  })
  it('refuses a second account with the same email and gives same-name businesses different links', async () => {
    const o = await owner('Twin Salon')
    const again = { owner: 'Someone', email: o.email, key: key('a'), business: 'Twin Salon', kind: 'salon' }
    expect((await new Client().call('POST', '/auth/signup', again)).status).toBe(409)
    const c = new Client()
    await c.call('POST', '/auth/signup', { ...again, email: 'other@example.com' })
    expect((await c.call('GET', '/app/me')).body.business.slug).toBe('twin-salon-2')
  })
  it('changing the password signs out other devices', async () => {
    const o = await owner('Password Salon')
    const other = new Client()
    await other.call('POST', '/auth/login', { email: o.email, key: key('a') })
    expect((await o.c.call('POST', '/auth/password', { old_key: key('c'), key: key('d') })).status).toBe(400)
    expect((await o.c.call('POST', '/auth/password', { old_key: key('a'), key: key('d') })).status).toBe(200)
    expect((await other.call('GET', '/app/me')).status).toBe(401)
    expect((await o.c.call('GET', '/app/me')).status).toBe(200)
  })
  it('limits password guesses and blocks requests from other sites', async () => {
    const o = await owner('Guess Salon')
    const c = new Client()
    let last = 0
    for (let i = 0; i < 11; i++) last = (await c.call('POST', '/auth/login', { email: o.email, key: key('b') })).status
    expect(last).toBe(429)
    const r = await o.c.call('PATCH', '/app/business', { name: 'Hacked' }, { Origin: 'https://evil.example' })
    expect(r.status).toBe(403)
  })
})

describe('booking', () => {
  it('books a free time, then hides it', async () => {
    const o = await owner('Booking Salon')
    const date = addDays(o.me.today, 3)
    const c = new Client()
    const page = (await c.call('GET', `/p/${o.slug}`)).body
    expect(page.services.length).toBe(4)
    expect(page.business.id).toBeUndefined()
    const url = `/p/${o.slug}/slots?service=${o.service}&from=${date}`
    const before = (await c.call<Record<string, FreeSlot[]>>('GET', url)).body[date]
    expect(before.some((s) => s.start === 600)).toBe(true)
    const r = await c.call('POST', `/p/${o.slug}/book`, guest(o, date, 600))
    expect(r.status).toBe(201)
    expect(r.body).toMatchObject({ start_min: 600, end_min: 645, status: 'confirmed', can_change: true })
    const after = (await c.call<Record<string, FreeSlot[]>>('GET', url)).body[date]
    expect(after.some((s) => s.start === 600 || s.start === 630)).toBe(false)
    expect(after.some((s) => s.start === 645)).toBe(true)
  })

  it('gives one slot to exactly one of 8 people who book at the same moment', async () => {
    const o = await owner('Race Salon')
    const date = addDays(o.me.today, 3)
    const all = await Promise.all(Array.from({ length: 8 }, (_, i) =>
      new Client().call('POST', `/p/${o.slug}/book`, guest(o, date, 600, `98765011${10 + i}`))))
    expect(all.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409, 409, 409])
  })

  it('refuses bad input', async () => {
    const o = await owner('Input Salon')
    const date = addDays(o.me.today, 3)
    const c = new Client()
    const book = (extra: object) => c.call('POST', `/p/${o.slug}/book`, { ...guest(o, date, 600), ...extra })
    expect((await book({ start: 100 })).status).toBe(409)
    expect((await book({ date: addDays(o.me.today, -1) })).status).toBe(409)
    expect((await book({ date: '2027-02-31' })).status).toBe(400)
    expect((await book({ phone: '12' })).status).toBe(400)
    expect((await book({ website: 'spam' })).status).toBe(400)
    expect((await c.call('GET', '/p/no-such-place')).status).toBe(404)
  })

  it('lets the customer move and cancel, but not too late', async () => {
    const o = await owner('Change Salon')
    const date = addDays(o.me.today, 3)
    const c = new Client()
    const { token } = (await c.call('POST', `/p/${o.slug}/book`, guest(o, date, 600))).body
    expect((await c.call('POST', `/m/${token}/move`, { date, start: 100 })).status).toBe(409)
    // 10:15 overlaps the old time, which must not block its own move.
    expect((await c.call('POST', `/m/${token}/move`, { date, start: 615 })).body.start_min).toBe(615)
    await o.c.call('PATCH', '/app/business', { cancel_hours: 168 })
    expect((await c.call('POST', `/m/${token}/cancel`)).status).toBe(409)
    await o.c.call('PATCH', '/app/business', { cancel_hours: 2 })
    expect((await c.call('POST', `/m/${token}/cancel`)).body.status).toBe('cancelled')
    expect((await c.call('POST', `/m/${token}/cancel`)).status).toBe(409)
    expect((await c.call('POST', `/p/${o.slug}/book`, guest(o, date, 615))).status).toBe(201)
  })

  it('never lets a visitor change an existing customer record', async () => {
    const o = await owner('Privacy Salon')
    const date = addDays(o.me.today, 3)
    const c = new Client()
    await c.call('POST', `/p/${o.slug}/book`, guest(o, date, 600))
    await c.call('POST', `/p/${o.slug}/book`, { ...guest(o, date, 720), name: 'Somebody Else', email: 'x@example.com' })
    const list = (await o.c.call('GET', '/app/customers')).body
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ name: 'Asha Rao', email: '', phone: '919876500001' })
  })

  it('shares "anyone" bookings between staff', async () => {
    const o = await owner('Team Salon')
    const date = addDays(o.me.today, 3)
    await o.c.call('POST', '/app/staff', { name: 'Second Person', service_ids: [o.service] })
    const c = new Client()
    const a = await c.call('POST', `/p/${o.slug}/book`, guest(o, date, 600))
    const b = await c.call('POST', `/p/${o.slug}/book`, guest(o, date, 600))
    const third = await c.call('POST', `/p/${o.slug}/book`, guest(o, date, 600))
    expect(a.body.staff_id).not.toBe(b.body.staff_id)
    expect(third.status).toBe(409)
  })
})

describe('owner tools', () => {
  it('keeps businesses apart', async () => {
    const a = await owner('Mine Salon')
    const b = await owner('Theirs Salon')
    const date = addDays(a.me.today, 3)
    await new Client().call('POST', `/p/${a.slug}/book`, guest(a, date, 600))
    const [k] = (await a.c.call<Booking[]>('GET', `/app/bookings?from=${date}`)).body
    expect((await b.c.call('GET', `/app/bookings?from=${date}`)).body).toEqual([])
    expect((await b.c.call('PATCH', `/app/bookings/${k.id}`, { status: 'cancelled' })).status).toBe(404)
    expect((await b.c.call('GET', `/app/customers/${k.customer_id}/bookings`)).body).toEqual([])
    expect((await b.c.call('PUT', `/app/staff/${a.staff}`, { name: 'Stolen' })).status).toBe(404)
    expect((await b.c.call('DELETE', `/app/services/${a.service}`)).status).toBe(404)
    expect((await b.c.call('POST', '/app/bookings', { ...guest(b, date, 600), staff: a.staff })).status).toBe(404)
    // A service of another business cannot be attached to your own staff.
    await b.c.call('PUT', `/app/staff/${b.staff}`, { name: 'Test Owner', service_ids: [a.service, b.service] })
    expect((await b.c.call('GET', '/app/me')).body.staff[0].service_ids).toEqual([b.service])
    expect((await b.c.call('PATCH', '/app/business', { slug: a.slug })).status).toBe(409)
  })

  it('adds counter bookings, blocks clashes, and restores only into free time', async () => {
    const o = await owner('Counter Salon')
    const date = addDays(o.me.today, 3)
    const add = (start: number) => o.c.call('POST', '/app/bookings', { ...guest(o, date, start), staff: o.staff })
    const first = (await add(600)).body
    expect((await add(630)).status).toBe(409)
    await o.c.call('PATCH', `/app/bookings/${first.id}`, { status: 'cancelled' })
    const second = (await add(630)).body
    expect((await o.c.call('PATCH', `/app/bookings/${first.id}`, { status: 'confirmed' })).status).toBe(409)
    expect((await o.c.call('PATCH', `/app/bookings/${second.id}`, { move: { staff: o.staff, date, start: 800 } })).status).toBe(200)
    expect((await o.c.call('PATCH', `/app/bookings/${first.id}`, { status: 'confirmed' })).status).toBe(200)
    await o.c.call('PATCH', `/app/bookings/${first.id}`, { status: 'done' })
    expect((await o.c.call('GET', '/app/customers')).body[0]).toMatchObject({ visits: 1, spent: 400 })
  })

  it('closes the calendar on a holiday and reports bookings already there', async () => {
    const o = await owner('Holiday Salon')
    const date = addDays(o.me.today, 3)
    await new Client().call('POST', `/p/${o.slug}/book`, guest(o, date, 600))
    const r = await o.c.call('POST', '/app/time-off', { staff_id: null, date_from: date, date_to: date, reason: 'Diwali' })
    expect(r.body.clashes).toBe(1)
    const free = (await new Client().call('GET', `/p/${o.slug}/slots?service=${o.service}&from=${date}`)).body
    expect(free[date]).toEqual([])
    expect(free[addDays(date, 1)].length).toBeGreaterThan(0)
  })

  it('checks opening hours and deletes the account with its data', async () => {
    const o = await owner('Delete Salon')
    const bad = Array.from({ length: 7 }, () => [[600, 500]])
    expect((await o.c.call('PATCH', '/app/business', { hours: bad })).status).toBe(400)
    expect((await o.c.call('POST', '/app/delete-account', { confirm: 'nope' })).status).toBe(400)
    expect((await o.c.call('POST', '/app/delete-account', { confirm: 'Delete Salon' })).status).toBe(200)
    expect((await new Client().call('GET', `/p/${o.slug}`)).status).toBe(404)
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM services WHERE business_id = ?').bind(o.me.business.id).first<{ n: number }>()
    expect(left!.n).toBe(0)
  })
})

describe('demo', () => {
  it('builds a private sample salon that expires', async () => {
    const c = new Client()
    expect((await c.call('POST', '/demo')).status).toBe(201)
    const me = (await c.call('GET', '/app/me')).body
    expect(me.business.is_demo).toBe(true)
    const list = (await c.call<Booking[]>('GET', `/app/bookings?from=${addDays(me.today, -29)}&to=${addDays(me.today, 6)}`)).body
    expect(list.length).toBeGreaterThan(60)
    expect(list.every((k) => k.staff_name && k.end_min > k.start_min)).toBe(true)
    await env.DB.prepare('UPDATE businesses SET expires_at = 1 WHERE id = ?').bind(me.business.id).run()
    expect((await c.call('GET', '/app/me')).status).toBe(401)
    await worker.scheduled!({} as ScheduledController, env)
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE business_id = ?').bind(me.business.id).first<{ n: number }>()
    expect(left!.n).toBe(0)
  })
})

describe('reminders', () => {
  it('emails once, a day ahead, and skips bookings without an email', async () => {
    const o = await owner('Reminder Salon')
    const date = addDays(o.me.today, 5)
    const c = new Client()
    const k = (await c.call('POST', `/p/${o.slug}/book`, { ...guest(o, date, 600), email: 'asha@example.com' })).body
    await c.call('POST', `/p/${o.slug}/book`, guest(o, date, 700 - 10))
    const mails: any[] = []
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
      mails.push(JSON.parse(init.body as string))
      return new Response('{}')
    })
    const on = { ...env, RESEND_API_KEY: 'test', MAIL_FROM: 'a@example.com', APP_URL: 'https://slot.example' }
    try {
      expect(await sendDueReminders(on, k.start_utc - DAY - HOUR)).toBe(0)
      expect(await sendDueReminders(on, k.start_utc - DAY + 1000)).toBe(1)
      expect(await sendDueReminders(on, k.start_utc - HOUR)).toBe(0)
      expect(mails).toHaveLength(1)
      expect(mails[0].to).toEqual(['asha@example.com'])
      expect(mails[0].text).toContain(`https://slot.example/m/${k.token}`)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
