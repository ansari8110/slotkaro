import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { z } from 'zod'

export interface Env {
  DB: D1Database
  /** Public address of the app, used for links in reminder emails. */
  APP_URL?: string
  RESEND_API_KEY?: string
  /** Sender, for example "SlotKaro <hello@example.com>". */
  MAIL_FROM?: string
}

export type App = { Bindings: Env; Variables: { userId: string; businessId: string } }
export type Ctx = Context<App>

export const HOUR = 3_600_000
export const DAY = 24 * HOUR

export function fail(status: 400 | 401 | 403 | 404 | 409 | 429, message: string): never {
  throw new HTTPException(status, { message })
}

const hex = (b: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

export const randomHex = (bytes: number) => hex(crypto.getRandomValues(new Uint8Array(bytes)))
export const newId = () => randomHex(8)

/** Short code people can read out. Leaves out look-alikes such as 0/O and 1/I. */
export function bookingCode(): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  return [...crypto.getRandomValues(new Uint8Array(6))].map((n) => chars[n % chars.length]).join('')
}

export async function sha256(s: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
}

/**
 * The browser already runs 600,000 PBKDF2 rounds before it sends anything (see src/api.ts).
 * This second, salted pass means a leaked table does not hold values that can sign in. It is
 * short because the free Workers plan allows only about 10 ms of CPU per request.
 */
export async function hashKey(key: string, salt: string): Promise<string> {
  const enc = new TextEncoder()
  const k = await crypto.subtle.importKey('raw', enc.encode(key), 'PBKDF2', false, ['deriveBits'])
  return hex(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 10_000 }, k, 256),
  )
}

export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** Reads and checks a JSON body. The error names the first field that is wrong. */
export async function body<T extends z.ZodType>(c: Ctx, schema: T): Promise<z.infer<T>> {
  const raw = await c.req.json().catch(() => fail(400, 'Could not read the request.'))
  const r = schema.safeParse(raw)
  if (r.success) return r.data
  const issue = r.error.issues[0]
  return fail(400, `${issue.path.join('.') || 'Request'}: ${issue.message}`)
}

/** Counts a hit and refuses once `max` is passed inside the window. IPs are stored only as hashes. */
export async function limit(c: Ctx, name: string, max: number, windowMs: number, who?: string): Promise<void> {
  const now = Date.now()
  const id = who ?? c.req.header('CF-Connecting-IP') ?? 'local'
  const key = await sha256(`${name}|${id}|${Math.floor(now / windowMs)}`)
  const row = await c.env.DB.prepare(
    `INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?)
     ON CONFLICT (key) DO UPDATE SET count = count + 1 RETURNING count`,
  )
    .bind(key, now + windowMs)
    .first<{ count: number }>()
  if ((row?.count ?? 0) > max) fail(429, 'Too many tries. Please wait a little and try again.')
}

/** Digits only, with the country code. Returns null when it cannot be a phone number. */
export function normalPhone(input: string, countryCode: string): string | null {
  let d = input.replace(/\D/g, '')
  if (!input.trim().startsWith('+')) {
    d = d.replace(/^0+/, '')
    if (d.length <= 10) d = countryCode + d
  }
  return d.length >= 9 && d.length <= 15 ? d : null
}

/** Runs work after the response when the platform allows it, and never fails the request. */
export async function later(c: Ctx, work: Promise<unknown>): Promise<void> {
  const safe = work.catch((e) => console.error('background work failed', e))
  try {
    c.executionCtx.waitUntil(safe)
  } catch {
    await safe
  }
}
