import { type FormEvent, useState } from 'react'
import { fmtDate, fmtTime } from '../../shared/time'
import type { Staff } from '../../shared/types'
import { api } from '../api'
import { Dialog, Field, HoursEditor, TimeInput, useAction, useToast } from '../ui'
import { useStore } from './store'

export default function Team() {
  const { staff, services, time_off, today, reload } = useStore()
  const [open, setOpen] = useState<Partial<Staff> | null>(null)
  const [leave, setLeave] = useState(false)
  const { busy, run } = useAction()
  const coming = time_off.filter((t) => t.date_to >= today)
  const range = (a: string, b: string) => (a === b ? fmtDate(a) : `${fmtDate(a)} to ${fmtDate(b)}`)
  return (
    <>
      <header className="page-head">
        <h1>Team</h1>
        <button className="btn primary" onClick={() => setOpen({})}>Add person</button>
      </header>
      <ul className="list">
        {staff.map((p) => (
          <li key={p.id}>
            <button onClick={() => setOpen(p)}>
              <span><strong>{p.name}</strong><small>{p.title || 'Team member'}{!p.active && ', hidden'}{p.hours && ', own hours'}</small></span>
              <small className={p.service_ids.length ? '' : 'warn'}>{services.filter((s) => p.service_ids.includes(s.id)).length} services</small>
            </button>
          </li>
        ))}
      </ul>
      <header className="page-head">
        <div><h2>Holidays and leave</h2><p className="muted">Customers cannot book these times.</p></div>
        <button className="btn" onClick={() => setLeave(true)}>Add time off</button>
      </header>
      {!coming.length && <p className="empty">No time off planned.</p>}
      <ul className="list">
        {coming.map((t) => (
          <li key={t.id} className="reminder">
            <span>
              <strong>{t.reason || (t.staff_id ? 'Leave' : 'Closed')}</strong>
              <small>{t.staff_id ? (staff.find((p) => p.id === t.staff_id)?.name ?? 'Removed person') : 'Everyone'}, {range(t.date_from, t.date_to)}
                {t.end_min - t.start_min < 1439 && `, ${fmtTime(t.start_min)} to ${fmtTime(t.end_min)}`}</small>
            </span>
            <button className="btn small" disabled={busy} onClick={() => run(async () => { await api(`/app/time-off/${t.id}`, 'DELETE'); await reload() }, 'Time off removed')}>Remove</button>
          </li>
        ))}
      </ul>
      {open && <StaffDialog person={open} onClose={() => setOpen(null)} />}
      {leave && <LeaveDialog onClose={() => setLeave(false)} />}
    </>
  )
}

function StaffDialog({ person, onClose }: { person: Partial<Staff>; onClose: () => void }) {
  const { services, business, reload } = useStore()
  const { busy, run } = useAction()
  const [f, setF] = useState({
    name: person.name ?? '', title: person.title ?? '', hours: person.hours ?? null, active: person.active ?? 1,
    service_ids: person.service_ids ?? services.map((s) => s.id),
  })
  const finish = async () => {
    await reload()
    onClose()
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      await (person.id ? api(`/app/staff/${person.id}`, 'PUT', f) : api('/app/staff', 'POST', f))
      await finish()
    }, 'Person saved')
  }
  return (
    <Dialog title={person.id ? 'Edit person' : 'Add person'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <div className="two">
          <Field label="Name"><input required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Role"><input maxLength={60} placeholder="Stylist, doctor, teacher" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        </div>
        <fieldset className="checks">
          <legend>What do they do?</legend>
          {services.map((s) => (
            <label className="check" key={s.id}>
              <input type="checkbox" checked={f.service_ids.includes(s.id)} onChange={(e) =>
                setF({ ...f, service_ids: e.target.checked ? [...f.service_ids, s.id] : f.service_ids.filter((x) => x !== s.id) })} />
              {s.name}
            </label>
          ))}
        </fieldset>
        <label className="check"><input type="checkbox" checked={!!f.hours} onChange={(e) => setF({ ...f, hours: e.target.checked ? business.hours : null })} />Works different hours from the business</label>
        {f.hours && <HoursEditor value={f.hours} onChange={(hours) => setF({ ...f, hours })} />}
        <label className="check"><input type="checkbox" checked={f.active === 1} onChange={(e) => setF({ ...f, active: e.target.checked ? 1 : 0 })} />Can be booked</label>
        <div className="row">
          <button className="btn primary" disabled={busy}>Save person</button>
          {person.id && <button type="button" className="btn danger-text" disabled={busy} onClick={() =>
            confirm(`Remove ${person.name}? Bookings already made are kept, so move those first if needed.`) && run(async () => { await api(`/app/staff/${person.id}`, 'DELETE'); await finish() }, 'Person removed')}>Remove</button>}
        </div>
      </form>
    </Dialog>
  )
}

function LeaveDialog({ onClose }: { onClose: () => void }) {
  const { staff, today, reload } = useStore()
  const toast = useToast()
  const { busy, run } = useAction()
  const [f, setF] = useState({ staff_id: '', date_from: today, date_to: today, start_min: 0, end_min: 1440, reason: '' })
  const [part, setPart] = useState(false)
  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      const r = await api<{ clashes: number }>('/app/time-off', 'POST', { ...f, staff_id: f.staff_id || null })
      await reload()
      onClose()
      toast(r.clashes ? `Saved. ${r.clashes} existing ${r.clashes === 1 ? 'booking is' : 'bookings are'} in this time. Please move or cancel ${r.clashes === 1 ? 'it' : 'them'}.` : 'Time off saved', r.clashes > 0)
    })
  }
  return (
    <Dialog title="Add time off" onClose={onClose}>
      <form className="form" onSubmit={save}>
        <Field label="Who is away?">
          <select value={f.staff_id} onChange={(e) => setF({ ...f, staff_id: e.target.value })}>
            <option value="">Everyone (business closed)</option>
            {staff.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <div className="two">
          <Field label="First day"><input type="date" required value={f.date_from} onChange={(e) => setF({ ...f, date_from: e.target.value, date_to: e.target.value > f.date_to ? e.target.value : f.date_to })} /></Field>
          <Field label="Last day"><input type="date" required min={f.date_from} value={f.date_to} onChange={(e) => setF({ ...f, date_to: e.target.value })} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={part} onChange={(e) => {
          setPart(e.target.checked)
          setF({ ...f, ...(e.target.checked ? { start_min: 780, end_min: 840 } : { start_min: 0, end_min: 1440 }) })
        }} />Only part of the day</label>
        {part && <div className="row"><TimeInput label="From" value={f.start_min} onChange={(m) => setF({ ...f, start_min: m })} /> to <TimeInput label="Until" value={f.end_min} onChange={(m) => setF({ ...f, end_min: m })} /></div>}
        <Field label="Reason (optional)"><input maxLength={80} placeholder="Diwali, lunch, training" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        <button className="btn primary" disabled={busy}>Save time off</button>
      </form>
    </Dialog>
  )
}
