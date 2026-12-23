import { type FormEvent, useState } from 'react'
import { fmtDuration, fmtMoney } from '../../shared/time'
import type { Service } from '../../shared/types'
import { api } from '../api'
import { Dialog, Field, useAction } from '../ui'
import { useStore } from './store'

export default function Services() {
  const { services, business, staff } = useStore()
  const [open, setOpen] = useState<Partial<Service> | null>(null)
  return (
    <>
      <header className="page-head">
        <h1>Services</h1>
        <button className="btn primary" onClick={() => setOpen({})}>Add service</button>
      </header>
      {!services.length && <p className="empty">Add your first service, so customers have something to book.</p>}
      <ul className="list">
        {services.map((s) => (
          <li key={s.id}>
            <button onClick={() => setOpen(s)}>
              <span>
                <strong>{s.name}</strong>
                <small>{fmtDuration(s.duration)}{s.category && `, ${s.category}`}{!s.active && ', hidden'}
                  {!!s.active && !staff.some((p) => p.active === 1 && p.service_ids.includes(s.id)) && <em className="warn">, nobody in the team does this yet</em>}</small>
              </span>
              <b>{s.price ? fmtMoney(s.price, business.currency) : 'Free'}</b>
            </button>
          </li>
        ))}
      </ul>
      {open && <ServiceDialog service={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function ServiceDialog({ service, onClose }: { service: Partial<Service>; onClose: () => void }) {
  const { reload, business, services } = useStore()
  const { busy, run } = useAction()
  const [f, setF] = useState({
    name: service.name ?? '', category: service.category ?? '', duration: String(service.duration ?? 30),
    price: String(service.price ?? ''), active: service.active ?? 1,
  })
  const finish = async () => {
    await reload()
    onClose()
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      const data = { ...f, duration: Number(f.duration), price: Number(f.price) }
      await (service.id ? api(`/app/services/${service.id}`, 'PUT', data) : api('/app/services', 'POST', data))
      await finish()
    }, 'Service saved')
  }
  return (
    <Dialog title={service.id ? 'Edit service' : 'Add service'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <Field label="Name"><input required minLength={2} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="two">
          <Field label="Minutes"><input required type="number" min={5} max={600} step={5} value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} /></Field>
          <Field label={`Price (${business.currency})`} hint="Write 0 if it is free"><input required type="number" min={0} max={10000000} step={1} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        </div>
        <Field label="Group (optional)" hint="Services with the same group are shown together">
          <input maxLength={40} list="groups" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
        </Field>
        <datalist id="groups">{[...new Set(services.map((s) => s.category))].filter(Boolean).map((c) => <option key={c} value={c} />)}</datalist>
        <label className="check"><input type="checkbox" checked={f.active === 1} onChange={(e) => setF({ ...f, active: e.target.checked ? 1 : 0 })} />Show on my booking page</label>
        <div className="row">
          <button className="btn primary" disabled={busy}>Save service</button>
          {service.id && <button type="button" className="btn danger-text" disabled={busy} onClick={() =>
            confirm(`Remove “${service.name}”? Bookings already made are kept.`) && run(async () => { await api(`/app/services/${service.id}`, 'DELETE'); await finish() }, 'Service removed')}>Remove</button>}
        </div>
      </form>
    </Dialog>
  )
}
