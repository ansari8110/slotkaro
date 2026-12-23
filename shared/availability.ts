import { addDays, weekday } from './time'
import type { FreeSlot, TimeOff, WeekHours } from './types'

export interface Busy {
  staff_id: string
  date: string
  start_min: number
  /** End of the appointment plus the buffer after it. */
  block_end: number
}

export interface AvailabilityInput {
  from: string
  days: number
  duration: number
  buffer: number
  step: number
  /** Current local date and minute at the business. */
  now: { date: string; min: number }
  minNotice: number
  maxDays: number
  businessHours: WeekHours
  staff: { id: string; hours: WeekHours | null }[]
  timeOff: Pick<TimeOff, 'staff_id' | 'date_from' | 'date_to' | 'start_min' | 'end_min'>[]
  busy: Busy[]
}

type Range = [number, number]

/** The parts of `a` that also fall inside `b`. */
function intersect(a: Range[], b: Range[]): Range[] {
  const out: Range[] = []
  for (const [s1, e1] of a)
    for (const [s2, e2] of b) {
      const s = Math.max(s1, s2)
      const e = Math.min(e1, e2)
      if (s < e) out.push([s, e])
    }
  return out
}

/** Free start times per day. A day with none is still present, with an empty list. */
export function availability(q: AvailabilityInput): Record<string, FreeSlot[]> {
  const lastDay = addDays(q.now.date, q.maxDays)
  const result: Record<string, FreeSlot[]> = {}

  for (let i = 0; i < q.days; i++) {
    const date = addDays(q.from, i)
    const slots = new Map<number, string[]>()
    result[date] = []
    if (date < q.now.date || date > lastDay) continue

    // Notice can reach past midnight, so count it in minutes from the start of today.
    const dayOffset = (Date.parse(date) - Date.parse(q.now.date)) / 60_000
    const earliest = q.now.min + q.minNotice - dayOffset
    const wd = weekday(date)

    for (const person of q.staff) {
      const open = q.businessHours[wd] ?? []
      const windows = person.hours ? intersect(open, person.hours[wd] ?? []) : open
      const blocked: Range[] = [
        ...q.timeOff
          .filter((t) => (!t.staff_id || t.staff_id === person.id) && t.date_from <= date && t.date_to >= date)
          .map((t): Range => [t.start_min, t.end_min]),
      ]
      const booked = q.busy.filter((b) => b.staff_id === person.id && b.date === date)

      for (const [open, close] of windows) {
        for (let start = Math.ceil(open / q.step) * q.step; start + q.duration <= close; start += q.step) {
          if (start < earliest) continue
          const end = start + q.duration
          if (blocked.some(([s, e]) => start < e && end > s)) continue
          if (booked.some((b) => start < b.block_end && end + q.buffer > b.start_min)) continue
          const list = slots.get(start)
          if (list) list.push(person.id)
          else slots.set(start, [person.id])
        }
      }
    }
    result[date] = [...slots].sort((a, b) => a[0] - b[0]).map(([start, staff]) => ({ start, staff }))
  }
  return result
}
