/** Dates are plain YYYY-MM-DD strings and times are minutes from midnight, both in the business's time zone. */

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay()
}

export function isDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** The local date and minute at an instant, in a time zone. */
export function localNow(tz: string, at = Date.now()): { date: string; min: number } {
  const p: Record<string, string> = {}
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(at))
  for (const x of parts) p[x.type] = x.value
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) }
}

/** The instant (ms) of a local date and minute. Two passes settle daylight saving changes. */
export function toUtc(date: string, min: number, tz: string): number {
  const wall = Date.parse(`${date}T00:00:00Z`) + min * 60_000
  let guess = wall
  for (let i = 0; i < 2; i++) {
    const l = localNow(tz, guess)
    const seen = Date.parse(`${l.date}T00:00:00Z`) + l.min * 60_000
    guess += wall - seen
  }
  return guess
}

export function fmtTime(min: number): string {
  const h = Math.floor(min / 60) % 24
  return `${h % 12 || 12}:${String(min % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

export function fmtDate(
  date: string,
  opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' },
  locale = 'en-IN',
): string {
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
}

export function fmtMoney(amount: number, currency: string): string {
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount)
}

export function fmtDuration(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return [h && `${h} hr`, m && `${m} min`].filter(Boolean).join(' ')
}
