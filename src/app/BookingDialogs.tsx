import { type FormEvent, useState } from 'react'
import { fmtDate, fmtDuration, fmtMoney, fmtTime, localNow } from '../../shared/time'
import type { Booking, Customer, FreeSlot, Status } from '../../shared/types'
import { api } from '../api'
import { Dialog, errorText, Field, Loading, SlotPicker, TimeInput, useAction, useLoad, whatsapp } from '../ui'
import { statusText, useStore } from './store'

/** Day, person and time. Shows free times, and lets the owner type any other one. */
function WhenFields({ service, value, onChange, ignore, anyService }: {
  service: string
  value: { staff: string; date: string; start: number | null }
  onChange: (v: { staff: string; date: string; start: number | null }) => void
  ignore?: string
  /** Lists everyone, even people who do not usually do this service. */
  anyService?: boolean
}) {
  const { staff } = useStore()
  const [custom, setCustom] = useState(false)
  const people = staff.filter((s) => s.active === 1 && (anyService || s.service_ids.includes(service) || s.id === value.staff))
  const url = service && value.staff ? `/app/slots?service=${service}&staff=${value.staff}&from=${value.date}&ignore=${ignore ?? ''}` : null
  const { data, error } = useLoad(url, () => api<FreeSlot[]>(url!))
  return (
    <>
      <div className="two">
        <Field label="Person">
          <select required value={value.staff} onChange={(e) => onChange({ ...value, staff: e.target.value })}>
            <option value="" disabled>Choose</option>
            {people.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Day">
          <input type="date" required value={value.date} onChange={(e) => e.target.value && onChange({ ...value, date: e.target.value, start: custom ? value.start : null })} />
        </Field>
      </div>
      <div className="field">
        <span>Time{value.start !== null && `: ${fmtTime(value.start)}`}</span>
        {custom ? <TimeInput label="Time" value={value.start ?? 600} onChange={(m) => onChange({ ...value, start: m })} />
          : !url ? <small>Choose a service and a person to see free times.</small>
          : !data ? <Loading error={error} />
          : data.length ? <div className="slot-box"><SlotPicker slots={data.map((s) => s.start)} value={value.start} onPick={(m) => onChange({ ...value, start: m })} /></div>
          : <small>No free times left on this day.</small>}
        <button type="button" className="link" onClick={() => {
          setCustom(!custom)
          onChange({ ...value, start: custom ? null : (value.start ?? 600) })
        }}>{custom ? 'Show free times' : 'Type another time'}</button>
      </div>
    </>
  )
}

export function NewBookingDialog({ start, onClose }: {
  start: { staff?: string; date?: string; start?: number; name?: string; phone?: string }; onClose: () => void
}) {
  const { services, staff, business, today, bump, openBooking } = useStore()
  const { busy, run } = useAction()
  const active = services.filter((s) => s.active === 1)
  const able = start.staff ? active.filter((s) => staff.find((p) => p.id === start.staff)?.service_ids.includes(s.id)) : active
  const [service, setService] = useState(able[0]?.id ?? active[0]?.id ?? '')
  const [when, setWhen] = useState(() => ({
    staff: start.staff ?? staff.find((p) => p.active === 1 && p.service_ids.includes(able[0]?.id))?.id ?? '',
    date: start.date ?? today,
    start: start.start ?? null as number | null,
  }))
  const [who, setWho] = useState({ name: start.name ?? '', phone: start.phone ?? '', email: '', note: '' })
  const { data: customers } = useLoad('customers', () => api<Customer[]>('/app/customers'))
  const typed = who.name.trim().toLowerCase()
  const digits = who.phone.replace(/\D/g, '')
  const matches = (customers ?? [])
    .filter((c) => (typed.length > 1 && c.name.toLowerCase().includes(typed)) || (digits.length > 3 && c.phone.includes(digits)))
    .filter((c) => `+${c.phone}` !== who.phone)
    .slice(0, 4)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (when.start === null) return
    void run(async () => {
      const b = await api<Booking>('/app/bookings', 'POST', { service, ...when, ...who })
      bump()
      onClose()
      openBooking(b)
    }, 'Booking saved')
  }

  return (
    <Dialog title="New booking" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Service">
          <select required value={service} onChange={(e) => {
            const id = e.target.value
            setService(id)
            const ok = staff.find((p) => p.id === when.staff)?.service_ids.includes(id)
            setWhen({ ...when, staff: ok ? when.staff : (staff.find((p) => p.active === 1 && p.service_ids.includes(id))?.id ?? ''), start: null })
          }}>
            {active.map((s) => <option key={s.id} value={s.id}>{s.name}, {fmtDuration(s.duration)}, {fmtMoney(s.price, business.currency)}</option>)}
          </select>
        </Field>
        <WhenFields service={service} value={when} onChange={setWhen} />
        <div className="two">
          <Field label="Customer name"><input required minLength={2} maxLength={80} autoComplete="off" value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} /></Field>
          <Field label="Mobile number"><input required type="tel" minLength={7} maxLength={25} autoComplete="off" value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} /></Field>
        </div>
        {matches.length > 0 && (
          <div className="chips">
            {matches.map((c) => (
              <button type="button" className="chip" key={c.id} onClick={() => setWho({ ...who, name: c.name, phone: `+${c.phone}`, email: c.email })}>{c.name}, +{c.phone}</button>
            ))}
          </div>
        )}
        <Field label="Note (optional)"><input maxLength={500} value={who.note} onChange={(e) => setWho({ ...who, note: e.target.value })} /></Field>
        <button className="btn primary big" disabled={busy || when.start === null}>{busy ? 'Saving…' : 'Save booking'}</button>
      </form>
    </Dialog>
  )
}

export function BookingDialog({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const { business, bump } = useStore()
  const { busy, run } = useAction()
  const [b, setB] = useState(booking)
  const [note, setNote] = useState(booking.note)
  const [move, setMove] = useState<{ staff: string; date: string; start: number | null } | null>(null)
  const [error, setError] = useState('')
  const patch = (data: object, done: string) => run(async () => {
    setError('')
    try {
      setB(await api<Booking>(`/app/bookings/${b.id}`, 'PATCH', data))
      setMove(null)
      bump()
    } catch (e) {
      setError(errorText(e))
      throw e
    }
  }, done)
  const status = (s: Status, label: string, done: string, cls = '') => (
    <button className={`btn ${cls}`} disabled={busy} onClick={() => patch({ status: s }, done)}>{label}</button>
  )
  const now = localNow(business.tz)
  const started = b.date < now.date || (b.date === now.date && b.start_min <= now.min)
  const message = `Hi ${b.cust_name}, this is ${business.name}. About your ${b.service_name} on ${fmtDate(b.date)} at ${fmtTime(b.start_min)}: `

  return (
    <Dialog title={b.cust_name} onClose={onClose}>
      <div className="form">
        <p className="lead">
          <span className={`tag ${b.status}`}>{statusText[b.status]}</span>{' '}
          {fmtDate(b.date, { weekday: 'long', day: 'numeric', month: 'long' })}, {fmtTime(b.start_min)} to {fmtTime(b.end_min)}
        </p>
        <dl className="pairs">
          <dt>Service</dt><dd>{b.service_name}, {fmtMoney(b.price, business.currency)}</dd>
          <dt>Person</dt><dd>{b.staff_name}</dd>
          <dt>Phone</dt><dd>+{b.cust_phone}</dd>
          {b.cust_email && <><dt>Email</dt><dd>{b.cust_email}</dd></>}
          <dt>Code</dt><dd>{b.code}, {b.source === 'online' ? 'booked online' : 'added by you'}</dd>
        </dl>
        {!business.is_demo && (
          <div className="row">
            <a className="btn" href={`tel:+${b.cust_phone}`}>Call</a>
            <a className="btn" href={whatsapp(b.cust_phone, message)} target="_blank" rel="noreferrer">WhatsApp</a>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {move ? (
          <>
            <WhenFields service={b.service_id} value={move} onChange={setMove} ignore={b.id} anyService />
            <div className="row">
              <button className="btn primary" disabled={busy || move.start === null} onClick={() => patch({ move }, 'Booking moved')}>Save new time</button>
              <button className="btn" onClick={() => setMove(null)}>Back</button>
            </div>
          </>
        ) : (
          <div className="row">
            {b.status === 'confirmed' ? (
              <>
                {status('done', 'Mark done', 'Marked as done', 'primary')}
                {started && status('no_show', 'Did not come', 'Marked as missed')}
                <button className="btn" onClick={() => setMove({ staff: b.staff_id, date: b.date, start: b.start_min })}>Change time</button>
                {status('cancelled', 'Cancel booking', 'Booking cancelled', 'danger-text')}
              </>
            ) : status('confirmed', b.status === 'cancelled' ? 'Bring back' : 'Undo', 'Back to booked')}
          </div>
        )}
        <Field label="Note"><textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {note !== b.note && <button className="btn" disabled={busy} onClick={() => patch({ note }, 'Note saved')}>Save note</button>}
      </div>
    </Dialog>
  )
}
