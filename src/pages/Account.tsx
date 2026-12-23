import { type FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { templates } from '../../shared/templates'
import type { Kind } from '../../shared/types'
import { api, passwordKey } from '../api'
import { errorText, Field, Logo, useLoad } from '../ui'

export default function Account({ mode }: { mode: 'signup' | 'login' | 'forgot' }) {
  const go = useNavigate()
  const [f, setF] = useState({ business: '', owner: '', phone: '', email: '', password: '', code: '' })
  const [kind, setKind] = useState<Kind>('salon')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { data: options } = useLoad('options', () => api<{ mail: boolean }>('/auth/options'))

  const input = (name: keyof typeof f, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} name={name} required={props.required ?? true} value={f[name]} onChange={(e) => setF({ ...f, [name]: e.target.value })} />
  )

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (mode === 'forgot' && !sent) {
        await api('/auth/forgot', 'POST', { email: f.email })
        setSent(true)
        return
      }
      const key = await passwordKey(f.email, f.password)
      if (mode === 'signup') {
        await api('/auth/signup', 'POST', {
          business: f.business, owner: f.owner, phone: f.phone, email: f.email, key, kind,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        })
      } else if (mode === 'login') await api('/auth/login', 'POST', { email: f.email, key })
      else await api('/auth/reset', 'POST', { email: f.email, code: f.code, key })
      go('/app')
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const password = (label: string, isNew: boolean) => (
    <Field label={label} hint={isNew ? 'At least 8 characters' : undefined}>
      {input('password', { type: 'password', minLength: isNew ? 8 : undefined, maxLength: 100, autoComplete: isNew ? 'new-password' : 'current-password' })}
    </Field>
  )
  const email = <Field label="Email">{input('email', { type: 'email', autoComplete: 'email', maxLength: 120, readOnly: sent })}</Field>

  return (
    <main className="account">
      <Link to="/" aria-label="SlotKaro home"><Logo /></Link>
      <form className="panel" onSubmit={submit}>
        {mode === 'signup' && (
          <>
            <h1>Create your booking page</h1>
            <fieldset className="kinds">
              <legend>What kind of business is it?</legend>
              {(Object.keys(templates) as Kind[]).map((k) => (
                <label key={k}><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /><span>{templates[k].label}</span></label>
              ))}
            </fieldset>
            <Field label="Business name">{input('business', { minLength: 2, maxLength: 80, autoComplete: 'organization' })}</Field>
            <Field label="Your name">{input('owner', { minLength: 2, maxLength: 80, autoComplete: 'name' })}</Field>
            <Field label="Business phone or WhatsApp (optional)" hint="Shown to customers on your booking page">
              {input('phone', { type: 'tel', required: false, maxLength: 25, autoComplete: 'tel' })}
            </Field>
            {email}
            {password('Password', true)}
          </>
        )}
        {mode === 'login' && <><h1>Sign in</h1>{email}{password('Password', false)}</>}
        {mode === 'forgot' && (
          <>
            <h1>Reset your password</h1>
            {email}
            {sent && (
              <>
                <p>If this email has an account, a 6-digit code is on its way.</p>
                <Field label="Code from the email">{input('code', { inputMode: 'numeric', pattern: '\\d{6}', autoComplete: 'one-time-code' })}</Field>
                {password('New password', true)}
              </>
            )}
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary big" disabled={busy}>
          {busy ? 'One moment…' : mode === 'signup' ? 'Create my booking page' : mode === 'login' ? 'Sign in' : sent ? 'Save new password' : 'Send code'}
        </button>
        {mode === 'login' && options?.mail && <Link to="/forgot">Forgot your password?</Link>}
      </form>
      <p>
        {mode === 'signup' ? <>Already have an account? <Link to="/login">Sign in</Link></> : <>New here? <Link to="/signup">Create a free account</Link></>}
      </p>
    </main>
  )
}
