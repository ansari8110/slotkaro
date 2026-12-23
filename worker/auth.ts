import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'
import { templates } from '../shared/templates'
import { mailOn, sendMail } from './mail'
import { type App, body, type Ctx, DAY, fail, hashKey, HOUR, later, limit, newId, randomHex, sameText, sha256 } from './util'

export const authApi = new Hono<App>()

const COOKIE = 'sk_session'
const email = z.email().max(120).transform((s) => s.toLowerCase())
/** The stretched password from the browser: 32 bytes as hex. The password itself never reaches the server. */
const key = z.string().regex(/^[0-9a-f]{64}$/, 'is not valid')

export async function startSession(c: Ctx, userId: string, ttl = 30 * DAY): Promise<void> {
  const token = randomHex(32)
  await c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, Date.now() + ttl)
    .run()
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: new URL(c.req.url).protocol === 'https:',
    path: '/',
    maxAge: ttl / 1000,
  })
}

export const signedIn = createMiddleware<App>(async (c, next) => {
  const token = getCookie(c, COOKIE)
  const row =
    token &&
    (await c.env.DB.prepare(
      `SELECT u.id, u.business_id FROM sessions s JOIN users u ON u.id = s.user_id
       JOIN businesses b ON b.id = u.business_id
       WHERE s.token_hash = ?1 AND s.expires_at > ?2 AND (b.expires_at IS NULL OR b.expires_at > ?2)`,
    )
      .bind(await sha256(token), Date.now())
      .first<{ id: string; business_id: string }>())
  if (!row) return fail(401, 'Please sign in.')
  c.set('userId', row.id)
  c.set('businessId', row.business_id)
  await next()
})

/** Finds a free web address such as "meera-salon", then "meera-salon-2" and so on. */
export async function freeSlug(db: D1Database, name: string): Promise<string> {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'book'
  const { results } = await db
    .prepare(`SELECT slug FROM businesses WHERE slug = ?1 OR slug GLOB ?1 || '-*'`)
    .bind(base)
    .all<{ slug: string }>()
  const used = new Set(results.map((r) => r.slug))
  if (!used.has(base)) return base
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`
}

authApi.get('/options', (c) => c.json({ mail: mailOn(c.env) }))

authApi.post('/signup', async (c) => {
  await limit(c, 'signup', 6, HOUR)
  const db = c.env.DB
  const q = await body(c, z.object({
    owner: z.string().trim().min(2).max(80),
    email,
    key,
    business: z.string().trim().min(2).max(80),
    kind: z.enum(['salon', 'clinic', 'tutor', 'other']),
    phone: z.string().trim().max(25).default(''),
    tz: z.string().max(60).default('Asia/Kolkata'),
  }))
  if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(q.email).first())
    fail(409, 'An account with this email already exists. Please sign in.')
  try {
    new Intl.DateTimeFormat('en', { timeZone: q.tz })
  } catch {
    fail(400, 'That time zone is not valid.')
  }

  const t = templates[q.kind]
  const now = Date.now()
  const [businessId, userId, staffId, salt] = [newId(), newId(), newId(), randomHex(16)]
  const services = t.services.map((s) => ({ ...s, id: newId() }))
  await db.batch([
    db
      .prepare('INSERT INTO businesses (id, slug, name, kind, phone, hours, tz, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(businessId, await freeSlug(db, q.business), q.business, q.kind, q.phone, JSON.stringify(t.hours), q.tz, now),
    db
      .prepare('INSERT INTO users (id, email, name, salt, hash, business_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(userId, q.email, q.owner, salt, await hashKey(q.key, salt), businessId, now),
    db.prepare('INSERT INTO staff (id, business_id, name, title) VALUES (?, ?, ?, ?)').bind(staffId, businessId, q.owner, t.staffTitle),
    ...services.map((s, i) =>
      db
        .prepare('INSERT INTO services (id, business_id, name, category, duration, price, sort) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(s.id, businessId, s.name, s.category, s.duration, s.price, i)),
    ...services.map((s) => db.prepare('INSERT INTO staff_services (staff_id, service_id) VALUES (?, ?)').bind(staffId, s.id)),
  ])
  await startSession(c, userId)
  return c.json({ ok: true }, 201)
})

authApi.post('/login', async (c) => {
  const q = await body(c, z.object({ email, key }))
  await limit(c, 'login-ip', 30, HOUR)
  await limit(c, 'login-email', 10, HOUR / 4, q.email)
  const u = await c.env.DB.prepare('SELECT id, salt, hash FROM users WHERE email = ?').bind(q.email)
    .first<{ id: string; salt: string; hash: string }>()
  // Hash even when there is no such user, so timing does not reveal who has an account.
  const got = await hashKey(q.key, u?.salt ?? 'none')
  if (!u || !sameText(got, u.hash)) return fail(401, 'Email or password is not right.')
  await startSession(c, u.id)
  return c.json({ ok: true })
})

authApi.post('/logout', async (c) => {
  const token = getCookie(c, COOKIE)
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run()
  deleteCookie(c, COOKIE, { path: '/' })
  return c.json({ ok: true })
})

authApi.post('/password', signedIn, async (c) => {
  const q = await body(c, z.object({ old_key: key, key }))
  await limit(c, 'password', 10, HOUR, c.get('userId'))
  const db = c.env.DB
  const u = await db.prepare('SELECT salt, hash FROM users WHERE id = ?').bind(c.get('userId')).first<{ salt: string; hash: string }>()
  if (!u || !sameText(await hashKey(q.old_key, u.salt), u.hash)) fail(400, 'Your current password is not right.')
  await setPassword(c, c.get('userId'), q.key)
  await startSession(c, c.get('userId'))
  return c.json({ ok: true })
})

/** Saves a new password and signs out every device. */
async function setPassword(c: Ctx, userId: string, newKey: string) {
  const salt = randomHex(16)
  const db = c.env.DB
  await db.batch([
    db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ?').bind(salt, await hashKey(newKey, salt), userId),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM resets WHERE user_id = ?').bind(userId),
  ])
}

authApi.post('/forgot', async (c) => {
  if (!mailOn(c.env)) fail(400, 'Password reset by email is not set up on this site.')
  const q = await body(c, z.object({ email }))
  await limit(c, 'forgot', 5, HOUR)
  await limit(c, 'forgot-email', 3, HOUR, q.email)
  const u = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(q.email).first<{ id: string }>()
  if (u) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
    await c.env.DB.prepare(
      `INSERT INTO resets (user_id, code_hash, expires_at) VALUES (?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0`,
    ).bind(u.id, await sha256(`${u.id}:${code}`), Date.now() + HOUR / 4).run()
    await later(c, sendMail(c.env, q.email, `${code} is your SlotKaro reset code`,
      [`Your password reset code is ${code}. It works for 15 minutes.`, 'If you did not ask for this, you can ignore this email.']))
  }
  return c.json({ ok: true }) // same answer either way, so this does not reveal who has an account
})

authApi.post('/reset', async (c) => {
  const q = await body(c, z.object({ email, code: z.string().regex(/^\d{6}$/, 'must be 6 digits'), key }))
  await limit(c, 'reset', 20, HOUR)
  const r = await c.env.DB.prepare(
    `UPDATE resets SET tries = tries + 1
     WHERE user_id = (SELECT id FROM users WHERE email = ?) AND expires_at > ? AND tries < 5 RETURNING user_id, code_hash`,
  ).bind(q.email, Date.now()).first<{ user_id: string; code_hash: string }>()
  if (!r || !sameText(r.code_hash, await sha256(`${r.user_id}:${q.code}`))) return fail(400, 'That code is wrong or has expired.')
  await setPassword(c, r.user_id, q.key)
  await startSession(c, r.user_id)
  return c.json({ ok: true })
})
