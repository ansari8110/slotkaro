import { fmtDate, fmtTime } from '../shared/time'
import type { Booking, Business } from '../shared/types'
import { BOOKING_COLUMNS, toBusiness } from './bookings'
import { type Env, HOUR } from './util'

export const mailOn = (env: Env) => !!(env.RESEND_API_KEY && env.MAIL_FROM)

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export async function sendMail(env: Env, to: string, subject: string, lines: string[], button?: [string, string]) {
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#151a2e;max-width:520px">
${lines.map((l) => `<p style="margin:0 0 14px">${esc(l)}</p>`).join('\n')}
${button ? `<p><a href="${esc(button[1])}" style="display:inline-block;background:#2b3fd6;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">${esc(button[0])}</a></p>` : ''}
</div>`
  const text = [...lines, ...(button ? [`${button[0]}: ${button[1]}`] : [])].join('\n\n')
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, html, text }),
  })
  if (!res.ok) throw new Error(`Email was refused (${res.status}): ${await res.text()}`)
}

type Moment = 'confirmed' | 'moved' | 'cancelled' | 'reminder'

export async function mailCustomer(env: Env, origin: string, b: Business, k: Booking, moment: Moment) {
  if (!mailOn(env) || !k.cust_email || b.is_demo) return
  const when = `${fmtDate(k.date, { weekday: 'long', day: 'numeric', month: 'long' })} at ${fmtTime(k.start_min)}`
  const subject = {
    confirmed: `Booked: ${k.service_name}, ${when}`,
    moved: `New time: ${k.service_name}, ${when}`,
    cancelled: `Cancelled: ${k.service_name}, ${when}`,
    reminder: `Reminder: ${k.service_name}, ${when}`,
  }[moment]
  const first = {
    confirmed: `Your appointment at ${b.name} is booked.`,
    moved: `Your appointment at ${b.name} has a new time.`,
    cancelled: `Your appointment at ${b.name} is cancelled.`,
    reminder: `This is a reminder of your appointment at ${b.name}.`,
  }[moment]
  await sendMail(
    env, k.cust_email, subject,
    [`Hi ${k.cust_name},`, first, `${k.service_name} with ${k.staff_name}, ${when}. Booking code ${k.code}.`, b.address].filter(Boolean),
    moment === 'cancelled' ? ['Book again', `${origin}/b/${b.slug}`] : ['View, move or cancel', `${origin}/m/${k.token}`],
  )
}

export async function mailOwner(env: Env, origin: string, b: Business, k: Booking, what: string) {
  if (!mailOn(env) || b.is_demo) return
  const owner = await env.DB.prepare('SELECT email FROM users WHERE business_id = ?').bind(b.id).first<{ email: string }>()
  if (!owner) return
  await sendMail(
    env, owner.email, `${what}: ${k.cust_name}, ${fmtDate(k.date)} ${fmtTime(k.start_min)}`,
    [`${k.cust_name} (+${k.cust_phone})`, `${k.service_name} with ${k.staff_name}, ${fmtDate(k.date)} at ${fmtTime(k.start_min)}.`, k.note].filter(Boolean),
    ['Open calendar', `${origin}/app/calendar?date=${k.date}`],
  )
}

/** Emails everyone whose reminder is due: a day before, or two hours before for late bookings. */
export async function sendDueReminders(env: Env, now = Date.now()): Promise<number> {
  if (!mailOn(env) || !env.APP_URL) return 0
  const { results } = await env.DB.prepare(
    `SELECT ${BOOKING_COLUMNS}, b.business_id FROM bookings b
     JOIN businesses z ON z.id = b.business_id AND z.is_demo = 0
     LEFT JOIN staff s ON s.id = b.staff_id
     WHERE b.status = 'confirmed' AND b.reminded_at IS NULL AND b.cust_email != ''
       AND b.start_utc > ?1 AND b.start_utc <= ?1 + ${24 * HOUR}
       AND (b.created_at <= b.start_utc - ${24 * HOUR} OR b.start_utc <= ?1 + ${2 * HOUR})
     ORDER BY b.start_utc LIMIT 12`,
  )
    .bind(now)
    .all<Booking & { business_id: string }>()

  let sent = 0
  for (const k of results) {
    try {
      const row = await env.DB.prepare('SELECT * FROM businesses WHERE id = ?').bind(k.business_id).first()
      await mailCustomer(env, env.APP_URL, toBusiness(row!), k, 'reminder')
      await env.DB.prepare('UPDATE bookings SET reminded_at = ? WHERE id = ?').bind(now, k.id).run()
      sent++
    } catch (e) {
      console.error('reminder failed, will retry on the next run', k.id, e)
    }
  }
  return sent
}
