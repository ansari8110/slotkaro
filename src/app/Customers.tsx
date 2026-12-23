import { type FormEvent, useState } from 'react'
import { fmtDate, fmtMoney, fmtTime } from '../../shared/time'
import type { Booking, Customer } from '../../shared/types'
import { api } from '../api'
import { Dialog, Field, Loading, useAction, useLoad } from '../ui'
import { statusText, useStore } from './store'

export default function Customers() {
  const { business, version } = useStore()
  const { data, error, reload } = useLoad(`customers#${version}`, () => api<Customer[]>('/app/customers'))
  const [find, setFind] = useState('')
  const [open, setOpen] = useState<Customer | null>(null)
  const q = find.trim().toLowerCase()
  const digits = q.replace(/\D/g, '')
  const list = data?.filter((c) => !q || c.name.toLowerCase().includes(q) || (digits.length > 2 && c.phone.includes(digits)))
  return (
    <>
      <header className="page-head">
        <h1>Customers</h1>
        <input type="search" placeholder="Search name or number" aria-label="Search customers" value={find} onChange={(e) => setFind(e.target.value)} />
      </header>
      {!list ? <Loading error={error} retry={reload} />
        : !data!.length ? <p className="empty">Customers are added here with their first booking.</p>
        : !list.length ? <p className="empty">Nobody matches “{find}”.</p>
        : (
          <ul className="list">
            {list.map((c) => (
              <li key={c.id}>
                <button onClick={() => setOpen(c)}>
                  <span><strong>{c.name}</strong><small>+{c.phone}{c.last_date && `, last booking ${fmtDate(c.last_date, { day: 'numeric', month: 'short', year: 'numeric' })}`}</small></span>
                  <span className="right">
                    <b>{fmtMoney(c.spent, business.currency)}</b>
                    <small>{c.visits} {c.visits === 1 ? 'visit' : 'visits'}{c.no_shows > 0 && <em className="warn">, missed {c.no_shows}</em>}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      {open && <CustomerDialog customer={open} onClose={() => { setOpen(null); void reload() }} />}
    </>
  )
}

function CustomerDialog({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const { openBooking, newBooking } = useStore()
  const { busy, run } = useAction()
  const [f, setF] = useState({ name: customer.name, email: customer.email, notes: customer.notes })
  const { data, error } = useLoad(customer.id, () => api<Booking[]>(`/app/customers/${customer.id}/bookings`))
  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(() => api(`/app/customers/${customer.id}`, 'PUT', f), 'Customer saved')
  }
  return (
    <Dialog title={customer.name} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <p className="muted">+{customer.phone}</p>
        <div className="two">
          <Field label="Name"><input required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Email"><input type="email" maxLength={120} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        </div>
        <Field label="Private notes" hint="Only you can see this. For example: allergies, or the usual style."><textarea rows={3} maxLength={1000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <div className="row">
          <button className="btn primary" disabled={busy}>Save</button>
          <button type="button" className="btn" onClick={() => { onClose(); newBooking({ name: customer.name, phone: `+${customer.phone}` }) }}>New booking</button>
        </div>
      </form>
      <h3>Bookings</h3>
      {!data ? <Loading error={error} /> : (
        <ul className="list compact">
          {data.map((b) => (
            <li key={b.id}>
              <button onClick={() => { onClose(); openBooking(b) }}>
                <span><strong>{fmtDate(b.date, { day: 'numeric', month: 'short', year: 'numeric' })}, {fmtTime(b.start_min)}</strong><small>{b.service_name} with {b.staff_name}</small></span>
                <span className={`tag ${b.status}`}>{statusText[b.status]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
