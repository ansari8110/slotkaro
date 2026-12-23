import { type CSSProperties, type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Business } from '../../shared/types'
import { api, passwordKey } from '../api'
import { Field, HoursEditor, useAction } from '../ui'
import { useStore } from './store'

/** White text is readable on every one of these (at least 4.5 to 1). */
const COLOURS = ['#2b3fd6', '#0b6e5f', '#a3275f', '#7a3bbf', '#b03a12', '#1f6f2e', '#0a628f', '#3a3f4f']

export default function Settings() {
  const { business, reload, user } = useStore()
  const [b, setB] = useState(business)
  const { busy, run } = useAction()
  const go = useNavigate()
  const [pass, setPass] = useState({ old: '', next: '' })
  const [name, setName] = useState('')

  const changed = (Object.keys(b) as (keyof Business)[]).filter((k) => JSON.stringify(b[k]) !== JSON.stringify(business[k]))
  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      setB(await api<Business>('/app/business', 'PATCH', Object.fromEntries(changed.map((k) => [k, b[k]]))))
      await reload()
    }, 'Settings saved')
  }
  const text = (k: 'name' | 'phone' | 'address' | 'about', props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input {...props} value={b[k]} onChange={(e) => setB({ ...b, [k]: e.target.value })} />
  )
  const choose = (k: 'slot_step' | 'min_notice' | 'max_days' | 'cancel_hours' | 'buffer', options: [number, string][]) => (
    <select value={b[k]} onChange={(e) => setB({ ...b, [k]: Number(e.target.value) })}>
      {!options.some(([v]) => v === b[k]) && <option value={b[k]}>{b[k]}</option>}
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  )

  return (
    <>
      <header className="page-head"><h1>Settings</h1></header>
      <form onSubmit={save}>
        <section className="panel form">
          <h2>Your business</h2>
          <div className="two">
            <Field label="Name">{text('name', { required: true, minLength: 2, maxLength: 80 })}</Field>
            <Field label="Phone or WhatsApp">{text('phone', { type: 'tel', maxLength: 25 })}</Field>
          </div>
          <Field label="Address" hint="Customers get a directions button">{text('address', { maxLength: 200 })}</Field>
          <Field label="One line about you">{text('about', { maxLength: 400 })}</Field>
          <Field label="Booking link" hint="Old links stop working if you change this">
            <span className="prefix"><span>/b/</span><input required minLength={3} maxLength={50} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={b.slug} onChange={(e) => setB({ ...b, slug: e.target.value.toLowerCase().replace(/\s+/g, '-') })} /></span>
          </Field>
          <fieldset className="colours">
            <legend>Colour of your booking page</legend>
            {COLOURS.map((c, i) => (
              <label key={c} style={{ '--c': c } as CSSProperties}><input type="radio" name="accent" aria-label={`Colour ${i + 1}`} checked={b.accent === c} onChange={() => setB({ ...b, accent: c })} /></label>
            ))}
          </fieldset>
          <div className="two">
            <Field label="Currency">
              <select value={b.currency} onChange={(e) => setB({ ...b, currency: e.target.value })}>
                {['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Country code" hint="Added to numbers typed without one"><input inputMode="numeric" pattern="\d{1,4}" required value={b.country_code} onChange={(e) => setB({ ...b, country_code: e.target.value })} /></Field>
          </div>
        </section>
        <section className="panel form">
          <h2>Opening hours</h2>
          <HoursEditor value={b.hours} onChange={(hours) => setB({ ...b, hours })} />
        </section>
        <section className="panel form">
          <h2>Booking rules</h2>
          <div className="two">
            <Field label="Start times every">{choose('slot_step', [[10, '10 minutes'], [15, '15 minutes'], [20, '20 minutes'], [30, '30 minutes'], [60, '1 hour']])}</Field>
            <Field label="Break after each booking">{choose('buffer', [[0, 'None'], [5, '5 minutes'], [10, '10 minutes'], [15, '15 minutes'], [30, '30 minutes']])}</Field>
            <Field label="Customers must book at least">{choose('min_notice', [[0, 'Any time before'], [60, '1 hour before'], [180, '3 hours before'], [720, '12 hours before'], [1440, '1 day before']])}</Field>
            <Field label="Customers can book up to">{choose('max_days', [[7, '1 week ahead'], [14, '2 weeks ahead'], [30, '30 days ahead'], [60, '60 days ahead'], [90, '90 days ahead'], [180, '180 days ahead']])}</Field>
            <Field label="Customers can cancel or move until">{choose('cancel_hours', [[0, 'The start time'], [2, '2 hours before'], [6, '6 hours before'], [24, '1 day before'], [48, '2 days before']])}</Field>
          </div>
        </section>
        {changed.length > 0 && (
          <div className="save-bar">
            <span>You have changes that are not saved.</span>
            <button type="button" className="btn small" onClick={() => setB(business)}>Undo</button>
            <button className="btn small primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
          </div>
        )}
      </form>
      {!business.is_demo && (
        <>
          <form className="panel form" onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              await api('/auth/password', 'POST', { old_key: await passwordKey(user.email, pass.old), key: await passwordKey(user.email, pass.next) })
              setPass({ old: '', next: '' })
            }, 'Password changed. Other devices are signed out.')
          }}>
            <h2>Password</h2>
            <p className="muted">Signed in as {user.email}</p>
            <input type="email" autoComplete="username" value={user.email} readOnly hidden />
            <div className="two">
              <Field label="Current password"><input type="password" required autoComplete="current-password" value={pass.old} onChange={(e) => setPass({ ...pass, old: e.target.value })} /></Field>
              <Field label="New password" hint="At least 8 characters"><input type="password" required minLength={8} maxLength={100} autoComplete="new-password" value={pass.next} onChange={(e) => setPass({ ...pass, next: e.target.value })} /></Field>
            </div>
            <div><button className="btn" disabled={busy}>Change password</button></div>
          </form>
          <details className="panel">
            <summary>Delete this account</summary>
            <form className="form" onSubmit={(e) => {
              e.preventDefault()
              void run(async () => { await api('/app/delete-account', 'POST', { confirm: name }); go('/') }, 'Account deleted')
            }}>
              <p>This deletes your booking page, customers and all bookings. It cannot be undone. Type <strong>{business.name}</strong> to continue.</p>
              <Field label="Business name"><input required value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <div><button className="btn danger" disabled={busy || name.trim() !== business.name}>Delete everything</button></div>
            </form>
          </details>
        </>
      )}
    </>
  )
}
