import { type CSSProperties, type MouseEvent, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { addDays, fmtDate, fmtTime, isDate, localNow, weekday } from '../../shared/time'
import type { Booking } from '../../shared/types'
import { api } from '../api'
import { Icon, Loading, useLoad } from '../ui'
import { useStore } from './store'

/** Pixels per minute in the day view. */
const PX = 1.2

export default function Calendar() {
  const s = useStore()
  const [params, setParams] = useSearchParams()
  const asked = params.get('date') ?? ''
  const date = isDate(asked) ? asked : s.today
  const week = params.get('view') === 'week'
  const [who, setWho] = useState('')
  const monday = addDays(date, -((weekday(date) + 6) % 7))
  const [from, to] = week ? [monday, addDays(monday, 6)] : [date, date]
  const { data, error, reload } = useLoad(`${from}${to}`, () => api<Booking[]>(`/app/bookings?from=${from}&to=${to}`))
  useEffect(() => void reload(), [s.version, reload])

  const show = (d: string, w = week) => setParams({ date: d, ...(w && { view: 'week' }) })
  const list = data?.filter((b) => b.status !== 'cancelled' && (!who || b.staff_id === who))

  return (
    <>
      <header className="page-head">
        <h1>{week ? `${fmtDate(from, { day: 'numeric', month: 'short' })} to ${fmtDate(to, { day: 'numeric', month: 'short' })}` : fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
        <div className="row tools">
          <button className="icon-btn" aria-label="Earlier" onClick={() => show(addDays(date, week ? -7 : -1))}><Icon name="left" /></button>
          <button className="btn small" onClick={() => show(s.today)}>Today</button>
          <button className="icon-btn" aria-label="Later" onClick={() => show(addDays(date, week ? 7 : 1))}><Icon name="right" /></button>
          <input type="date" aria-label="Go to a day" value={date} onChange={(e) => e.target.value && show(e.target.value)} />
          <span className="switch">
            <button aria-pressed={!week} onClick={() => show(date, false)}>Day</button>
            <button aria-pressed={week} onClick={() => show(date, true)}>Week</button>
          </span>
          {s.staff.length > 1 && (
            <select aria-label="Show one person" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Everyone</option>
              {s.staff.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
        </div>
      </header>
      {!list ? <Loading error={error} retry={reload} />
        : week ? <Week from={from} list={list} onDay={(d) => show(d, false)} />
        : <Day date={date} list={list} who={who} />}
    </>
  )
}

function Week({ from, list, onDay }: { from: string; list: Booking[]; onDay: (d: string) => void }) {
  const { today, openBooking } = useStore()
  return (
    <div className="week">
      {Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((d) => {
        const day = list.filter((b) => b.date === d)
        return (
          <section key={d} className={d === today ? 'is-today' : ''}>
            <button className="week-day" onClick={() => onDay(d)}>
              <strong>{fmtDate(d)}</strong><span>{day.length || 'None'}</span>
            </button>
            {day.map((b) => (
              <button key={b.id} className={`event flat ${b.status}`} onClick={() => openBooking(b)}>
                <strong>{fmtTime(b.start_min)}</strong> {b.cust_name}<small>{b.service_name}</small>
              </button>
            ))}
          </section>
        )
      })}
    </div>
  )
}

function Day({ date, list, who }: { date: string; list: Booking[]; who: string }) {
  const { staff, business, time_off, today, openBooking, newBooking } = useStore()
  const people = staff.filter((p) => (who ? p.id === who : p.active === 1 || list.some((b) => b.staff_id === p.id)))
  // Someone removed from the team can still have bookings on this day.
  const gone = list.filter((b) => !staff.some((p) => p.id === b.staff_id))
  const columns = [...people.map((p) => ({ id: p.id, name: p.name, hours: p.hours })),
    ...[...new Map(gone.map((b) => [b.staff_id, b.staff_name]))].map(([id, name]) => ({ id, name, hours: null }))]
  const open = business.hours[weekday(date)]
  const first = Math.min(...open.map((w) => w[0]), ...list.map((b) => b.start_min), 600)
  const last = Math.max(...open.map((w) => w[1]), ...list.map((b) => b.end_min), 1080)
  const top = Math.floor(first / 60) * 60
  const end = Math.ceil(last / 60) * 60
  const now = localNow(business.tz).min
  const nowRef = useRef<HTMLDivElement>(null)
  useEffect(() => nowRef.current?.scrollIntoView({ block: 'nearest' }), [date])
  const at = (a: number, b: number): CSSProperties => ({ top: (a - top) * PX, height: (b - a) * PX })

  /** The parts of the day when this person does not work. */
  function shut(p: { id: string; hours: (typeof staff)[number]['hours'] }): { a: number; b: number; why: string }[] {
    const wd = weekday(date)
    const works = (m: number) => open.some(([a, b]) => m >= a && m < b) && (!p.hours || p.hours[wd].some(([a, b]) => m >= a && m < b))
    const out: { a: number; b: number; why: string }[] = []
    for (let m = top; m < end; m += 5) {
      if (works(m)) continue
      const prev = out.at(-1)
      if (prev?.b === m) prev.b = m + 5
      else out.push({ a: m, b: m + 5, why: '' })
    }
    for (const t of time_off)
      if ((!t.staff_id || t.staff_id === p.id) && t.date_from <= date && t.date_to >= date)
        out.push({ a: Math.max(top, t.start_min), b: Math.min(end, t.end_min), why: t.reason || (t.staff_id ? 'Leave' : 'Closed') })
    return out.filter((x) => x.b > x.a)
  }

  function clickEmpty(e: MouseEvent<HTMLDivElement>, id: string) {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('shut')) return
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top
    newBooking({ staff: id, date, start: top + Math.floor(y / PX / 15) * 15 })
  }

  return (
    <>
      <p className="muted small">Tap an empty time to add a booking. Grey areas are outside working hours.</p>
      <div className="day-grid">
        <div className="hours-col" style={{ height: (end - top) * PX }}>
          {Array.from({ length: (end - top) / 60 }, (_, i) => <span key={i} style={{ top: i * 60 * PX }}>{fmtTime(top + i * 60).replace(':00', '')}</span>)}
        </div>
        {columns.map((p) => (
          <section key={p.id} className="staff-col" aria-label={p.name}>
            <h2>{p.name}</h2>
            <div className="lane" style={{ height: (end - top) * PX, '--hour': `${60 * PX}px` } as CSSProperties} onClick={(e) => clickEmpty(e, p.id)}>
              {shut(p).map((x, i) => <div key={i} className="shut" style={at(x.a, x.b)}>{x.why}</div>)}
              {date === today && now > top && now < end && <div ref={p === columns[0] ? nowRef : undefined} className="now" style={{ top: (now - top) * PX }} />}
              {list.filter((b) => b.staff_id === p.id).map((b) => (
                <button key={b.id} className={`event ${b.status} ${b.end_min - b.start_min < 35 ? 'tiny' : ''}`} style={at(b.start_min, b.end_min)} onClick={() => openBooking(b)}>
                  <strong>{b.cust_name}</strong><small>{fmtTime(b.start_min)}, {b.service_name}</small>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  )
}
