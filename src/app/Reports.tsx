import { useState } from 'react'
import { addDays, fmtDate, fmtMoney, fmtTime } from '../../shared/time'
import type { Booking } from '../../shared/types'
import { api } from '../api'
import { download, Loading, useLoad } from '../ui'
import { statusText, useStore } from './store'

export default function Reports() {
  const { today, business, version } = useStore()
  const [days, setDays] = useState(30)
  const from = addDays(today, 1 - days)
  const { data, error, reload } = useLoad(`${from}${today}#${version}`, () => api<Booking[]>(`/app/bookings?from=${from}&to=${today}`))
  const money = (n: number) => fmtMoney(n, business.currency)

  function csv() {
    // A leading = + - or @ would run as a formula in Excel, so it gets a quote in front.
    const cell = (v: string | number) => `"${String(v).replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`
    const rows = [['Date', 'Time', 'Customer', 'Phone', 'Service', 'Person', 'Price', 'Status', 'Source', 'Code'],
      ...data!.map((b) => [b.date, fmtTime(b.start_min), b.cust_name, b.cust_phone, b.service_name, b.staff_name, b.price, statusText[b.status], b.source, b.code])]
    download(`bookings-${from}-to-${today}.csv`, 'text/csv', '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n'))
  }

  const head = (
    <header className="page-head">
      <h1>Reports</h1>
      <div className="row tools">
        <span className="switch">{[7, 30, 90].map((d) => <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>)}</span>
        <button className="btn small" disabled={!data?.length} onClick={csv}>Download CSV</button>
      </div>
    </header>
  )
  if (!data) return <>{head}<Loading error={error} retry={reload} /></>
  if (!data.length) return <>{head}<p className="empty">No bookings in the last {days} days yet. Numbers appear after your first visits.</p></>

  const done = data.filter((b) => b.status === 'done')
  const missed = data.filter((b) => b.status === 'no_show').length
  const kept = data.filter((b) => b.status !== 'cancelled')
  const earned = done.reduce((n, b) => n + b.price, 0)
  const size = days === 90 ? 7 : 1
  // Blocks end today, so the newest bar is never a half-empty future week.
  const bars = Array.from({ length: Math.ceil(days / size) }, (_, i) => {
    const end = addDays(today, -i * size)
    const start = addDays(end, 1 - size) < from ? from : addDays(end, 1 - size)
    const inside = done.filter((b) => b.date >= start && b.date <= end)
    return { start, end, visits: inside.length, value: inside.reduce((n, b) => n + b.price, 0) }
  }).reverse()

  const top = (pick: (b: Booking) => string) => {
    const m = new Map<string, { value: number; visits: number }>()
    for (const b of done) {
      const x = m.get(pick(b)) ?? { value: 0, visits: 0 }
      m.set(pick(b), { value: x.value + b.price, visits: x.visits + 1 })
    }
    return [...m].map(([name, x]) => ({ name, ...x })).sort((a, b) => b.value - a.value).slice(0, 8)
  }

  return (
    <>
      {head}
      <div className="stats">
        <div><span>Earned</span><b>{money(earned)}</b></div>
        <div><span>Visits done</span><b>{done.length}</b></div>
        <div><span>Missed visits</span><b>{done.length + missed ? Math.round((missed / (done.length + missed)) * 100) : 0}%</b></div>
        <div><span>Booked online</span><b>{kept.length ? Math.round((kept.filter((b) => b.source === 'online').length / kept.length) * 100) : 0}%</b></div>
      </div>
      <section className="panel">
        <h2>Earned per {size === 1 ? 'day' : 'week'}</h2>
        <Bars bars={bars} money={money} />
        <details>
          <summary>Show as a table</summary>
          <table className="table">
            <thead><tr><th>{size === 1 ? 'Day' : 'Week'}</th><th>Visits</th><th>Earned</th></tr></thead>
            <tbody>{bars.map((b) => <tr key={b.start}><td>{label(b)}</td><td>{b.visits}</td><td>{money(b.value)}</td></tr>)}</tbody>
          </table>
        </details>
      </section>
      <div className="two">
        <Ranking title="Top services" rows={top((b) => b.service_name)} money={money} />
        <Ranking title="Team" rows={top((b) => b.staff_name)} money={money} />
      </div>
    </>
  )
}

const short = (d: string) => fmtDate(d, { day: 'numeric', month: 'short' })
const label = (b: { start: string; end: string }) => (b.start === b.end ? fmtDate(b.start) : `${short(b.start)} to ${short(b.end)}`)

/** A round number at or above the largest value, so the axis reads easily. */
function ceiling(n: number): number {
  const p = 10 ** Math.floor(Math.log10(n || 1))
  return ([1, 2, 5, 10].find((m) => m * p >= n) ?? 10) * p
}

function Bars({ bars, money }: { bars: { start: string; end: string; visits: number; value: number }[]; money: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = ceiling(Math.max(...bars.map((b) => b.value), 100))
  const every = Math.ceil(bars.length / 6)
  return (
    <div className="bars" role="img" aria-label="Bar chart of earnings. The same numbers are in the table below." onPointerLeave={() => setHover(null)}>
      <div className="bars-axis"><span>{money(max)}</span><span>{money(max / 2)}</span><span>{money(0)}</span></div>
      <div className="bars-plot">
        {bars.map((b, i) => (
          <div key={b.start} className="bar-hit" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
            <i style={{ height: `${(b.value / max) * 100}%` }} className={hover === i ? 'on' : ''} />
            {i % every === 0 && <span>{short(b.start)}</span>}
            {hover === i && (
              <div className={`tip ${i > bars.length * 0.7 ? 'end' : i < bars.length * 0.3 ? 'begin' : ''}`}>
                <b>{money(b.value)}</b>{b.visits} {b.visits === 1 ? 'visit' : 'visits'}, {label(b)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function Ranking({ title, rows, money }: { title: string; rows: { name: string; value: number; visits: number }[]; money: (n: number) => string }) {
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <section className="panel">
      <h2>{title}</h2>
      {!rows.length && <p className="muted">Nothing marked as done yet.</p>}
      <ul className="ranking">
        {rows.map((r) => (
          <li key={r.name}>
            <span>{r.name}</span><b>{money(r.value)}</b>
            <i><em style={{ width: `${(r.value / max) * 100}%` }} /></i>
            <small>{r.visits} {r.visits === 1 ? 'visit' : 'visits'}</small>
          </li>
        ))}
      </ul>
    </section>
  )
}
