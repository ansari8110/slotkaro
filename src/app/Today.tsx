import { useState } from 'react'
import { Link } from 'react-router'
import { fmtDate, fmtMoney, fmtTime, localNow } from '../../shared/time'
import type { Booking } from '../../shared/types'
import { api } from '../api'
import { copy, Loading, useLoad, useToast } from '../ui'
import { statusText, useStore } from './store'

export default function Today() {
  const { today, business, version, openBooking, newBooking, user } = useStore()
  const { data, error, reload } = useLoad(`${today}#${version}`, () => api<Booking[]>(`/app/bookings?from=${today}`))
  const [last, setLast] = useState<Booking[]>()
  if (data && data !== last) setLast(data) // keep the old list on screen during a refresh
  const list = (data ?? last)?.filter((b) => b.status !== 'cancelled')
  if (!list) return <Loading error={error} retry={reload} />

  const now = localNow(business.tz).min
  const waiting = list.filter((b) => b.status === 'confirmed')
  const next = waiting.find((b) => b.end_min > now)
  const toClose = waiting.filter((b) => b.end_min <= now)
  const over = list.filter((b) => b.status !== 'confirmed' && b.end_min <= now)
  const rest = list.filter((b) => !over.includes(b))
  const earned = list.filter((b) => b.status === 'done').reduce((n, b) => n + b.price, 0)
  const expected = waiting.reduce((n, b) => n + b.price, 0)

  const agenda = (rows: Booking[]) => (
    <ol className="agenda">
      {rows.map((b) => (
        <li key={b.id} className={`${b.status} ${b === next ? 'next' : ''}`}>
          <button onClick={() => openBooking(b)}>
            <time>{fmtTime(b.start_min)}</time>
            <span><strong>{b.cust_name}</strong><small>{b.service_name} with {b.staff_name}</small></span>
            <span className={`tag ${b.status}`}>{b === next ? (b.start_min <= now ? 'Now' : 'Next') : statusText[b.status]}</span>
          </button>
        </li>
      ))}
    </ol>
  )

  return (
    <>
      <header className="page-head">
        <div>
          <h1>{fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
          <p className="muted">{list.length === 0 ? `No bookings today, ${user.name}.` : `${list.length} ${list.length === 1 ? 'booking' : 'bookings'} today at ${business.name}`}</p>
        </div>
      </header>
      {!business.is_demo && <StartList />}
      {list.length > 0 && (
        <div className="stats">
          <div><span>Still to come</span><b>{waiting.filter((b) => b.end_min > now).length}</b></div>
          <div><span>Earned so far</span><b>{fmtMoney(earned, business.currency)}</b></div>
          <div><span>Still expected</span><b>{fmtMoney(expected, business.currency)}</b></div>
        </div>
      )}
      {toClose.length > 0 && (
        <p className="notice">{toClose.length === 1 ? '1 visit is' : `${toClose.length} visits are`} over but not marked. Open each one and choose “Mark done” or “Did not come”.</p>
      )}
      {list.length === 0 ? (
        <div className="empty">
          <p>Bookings from your link appear here by themselves. For a phone call or a walk-in, add one yourself.</p>
          <button className="btn primary" onClick={() => newBooking()}>Add a booking</button>
        </div>
      ) : (
        <>
          {over.length > 0 && (
            <details className="earlier" open={!rest.length}>
              <summary>Earlier today: {over.length}</summary>
              {agenda(over)}
            </details>
          )}
          {agenda(rest)}
        </>
      )}
    </>
  )
}

/** First steps for a new account. The owner can hide it at any time. */
function StartList() {
  const { business } = useStore()
  const key = `sk-start-${business.id}`
  const [hidden, setHidden] = useState(() => localStorage.getItem(key) === '1')
  const toast = useToast()
  if (hidden) return null
  const url = `${location.origin}/b/${business.slug}`
  return (
    <section className="panel start">
      <h2>Your booking page is live</h2>
      <p>We filled in common services, prices and hours. Check these three things, then share your link.</p>
      <div className="row">
        <Link className="btn" to="/app/services">1. Services and prices</Link>
        <Link className="btn" to="/app/settings">2. Opening hours</Link>
        <Link className="btn" to="/app/team">3. Team</Link>
      </div>
      <div className="link-box">
        <a href={url} target="_blank" rel="noreferrer">{url}</a>
        <button className="btn primary" onClick={() => copy(url).then(() => toast('Link copied'), () => toast('Could not copy. Press and hold the link instead.', true))}>Copy link</button>
      </div>
      <button className="link" onClick={() => { localStorage.setItem(key, '1'); setHidden(true) }}>Hide this</button>
    </section>
  )
}
