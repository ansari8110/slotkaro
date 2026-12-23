import { describe, expect, it } from 'vitest'
import { availability, type AvailabilityInput } from '../shared/availability'
import { addDays, localNow, toUtc, weekday } from '../shared/time'
import type { WeekHours } from '../shared/types'

const every = (w: [number, number][]): WeekHours => Array.from({ length: 7 }, () => w)
const base: AvailabilityInput = {
  from: '2027-01-04', days: 1, duration: 60, buffer: 0, step: 30,
  now: { date: '2027-01-01', min: 600 }, minNotice: 0, maxDays: 30,
  businessHours: every([[600, 780]]), staff: [{ id: 'a', hours: null }], timeOff: [], busy: [],
}
const starts = (q: Partial<AvailabilityInput>, date = '2027-01-04') => availability({ ...base, ...q })[date].map((s) => s.start)

describe('availability', () => {
  it('offers only starts that finish before closing', () => expect(starts({})).toEqual([600, 630, 660, 690, 720]))
  it('skips times that touch a booking, and allows back to back', () =>
    expect(starts({ busy: [{ staff_id: 'a', date: '2027-01-04', start_min: 660, block_end: 720 }] })).toEqual([600, 720]))
  it('keeps the buffer free on both sides', () =>
    expect(starts({ buffer: 30, busy: [{ staff_id: 'a', date: '2027-01-04', start_min: 690, block_end: 750 }] })).toEqual([600]))
  it('ignores bookings of other people', () =>
    expect(starts({ busy: [{ staff_id: 'b', date: '2027-01-04', start_min: 600, block_end: 780 }] })).toHaveLength(5))
  it('uses the overlap of business hours and personal hours', () =>
    expect(starts({ staff: [{ id: 'a', hours: every([[690, 900]]) }] })).toEqual([690, 720]))
  it('handles a lunch break in the hours', () =>
    expect(starts({ businessHours: every([[600, 660], [720, 780]]) })).toEqual([600, 720]))
  it('respects closed days', () => {
    const hours = every([[600, 780]])
    hours[weekday('2027-01-04')] = []
    expect(starts({ businessHours: hours })).toEqual([])
  })
  it('blocks holidays for everyone and leave for one person', () => {
    const off = { date_from: '2027-01-03', date_to: '2027-01-05', start_min: 0, end_min: 1440 }
    expect(starts({ timeOff: [{ ...off, staff_id: null }] })).toEqual([])
    const r = availability({ ...base, staff: [{ id: 'a', hours: null }, { id: 'b', hours: null }], timeOff: [{ ...off, staff_id: 'a' }] })
    expect(r['2027-01-04'][0]).toEqual({ start: 600, staff: ['b'] })
  })
  it('applies notice today, and across midnight', () => {
    expect(starts({ now: { date: '2027-01-04', min: 610 }, minNotice: 60 })).toEqual([690, 720])
    expect(starts({ now: { date: '2027-01-03', min: 660 }, minNotice: 1440 })).toEqual([660, 690, 720])
  })
  it('stops at the booking window and never offers the past', () => {
    expect(starts({ maxDays: 2 })).toEqual([])
    expect(starts({ now: { date: '2027-01-05', min: 0 } })).toEqual([])
  })
})

describe('time', () => {
  it('adds days over month and leap-year ends', () => {
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
  })
  it('converts India time to UTC', () => {
    expect(new Date(toUtc('2027-01-04', 600, 'Asia/Kolkata')).toISOString()).toBe('2027-01-04T04:30:00.000Z')
    expect(localNow('Asia/Kolkata', Date.parse('2027-01-03T20:00:00Z'))).toEqual({ date: '2027-01-04', min: 90 })
  })
  it('follows daylight saving', () => {
    expect(new Date(toUtc('2027-01-04', 600, 'Europe/London')).toISOString()).toBe('2027-01-04T10:00:00.000Z')
    expect(new Date(toUtc('2027-07-05', 600, 'Europe/London')).toISOString()).toBe('2027-07-05T09:00:00.000Z')
  })
})
