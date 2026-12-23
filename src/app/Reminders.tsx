import { addDays, fmtDate, fmtTime, localNow } from '../../shared/time'
import type { Booking } from '../../shared/types'
import { api } from '../api'
import { Loading, useLoad, useToast, whatsapp } from '../ui'
import { useStore } from './store'

export default function Reminders() {
  const { today, business, mail } = useStore()
  const toast = useToast()
  const to = addDays(today, 2)
  const { data, error, reload } = useLoad(today, () => api<Booking[]>(`/app/bookings?from=${today}&to=${to}`))
  if (!data) return <Loading error={error} retry={reload} />
  const now = localNow(business.tz).min
  const list = data.filter((b) => b.status === 'confirmed' && (b.date > today || b.start_min > now))

  const text = (b: Booking) =>
    `Hi ${b.cust_name}, a reminder of your appointment at ${business.name}: ${b.service_name} with ${b.staff_name}, ` +
    `${fmtDate(b.date, { weekday: 'long', day: 'numeric', month: 'long' })} at ${fmtTime(b.start_min)}. ` +
    `To change or cancel: ${location.origin}/m/${b.token}`
  const mark = async (b: Booking, reminded: boolean) => {
    try {
      await api(`/app/bookings/${b.id}`, 'PATCH', { reminded })
      await reload()
    } catch {
      toast('Could not save that. Please try again.', true)
    }
  }

  return (
    <>
      <header className="page-head"><div>
        <h1>Reminders</h1>
        <p className="muted">{mail
          ? 'Customers who gave an email get a reminder a day before, by themselves. For everyone else, tap to send one on WhatsApp.'
          : 'Tap a name to open WhatsApp with the message already written. You only press send.'}</p>
      </div></header>
      {!list.length && <p className="empty">No bookings today, tomorrow or the day after. Nobody to remind.</p>}
      {[today, addDays(today, 1), to].map((d, i) => {
        const day = list.filter((b) => b.date === d)
        if (!day.length) return null
        const left = day.filter((b) => !b.reminded_at).length
        return (
          <section key={d}>
            <h2>{['Today', 'Tomorrow', fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })][i]} <span className="muted">{left ? `${left} to remind` : 'all reminded'}</span></h2>
            <ul className="list">
              {day.map((b) => (
                <li key={b.id} className="reminder">
                  <span><strong>{b.cust_name}</strong><small>{fmtTime(b.start_min)}, {b.service_name}</small></span>
                  {b.reminded_at ? <button className="btn small quiet" onClick={() => mark(b, false)}>Reminded, undo</button>
                    : business.is_demo ? <button className="btn small primary" onClick={() => { toast('In a real account this opens WhatsApp with the message ready.'); void mark(b, true) }}>Send on WhatsApp</button>
                    : <a className="btn small primary" href={whatsapp(b.cust_phone, text(b))} target="_blank" rel="noreferrer" onClick={() => void mark(b, true)}>Send on WhatsApp</a>}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {list.length > 0 && <details className="panel"><summary>See the message</summary><p>{text(list[0])}</p></details>}
    </>
  )
}
