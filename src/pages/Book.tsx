import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { fmtDate, fmtDuration, fmtMoney, fmtTime } from '../../shared/time'
import type { Service, Staff } from '../../shared/types'
import { api, ApiError } from '../api'
import { useLanguage } from '../i18n'
import { errorText, Field, Icon, Loading, useLoad } from '../ui'
import { type Shop, ShopPage, TimeStep } from './shared'

type Person = Pick<Staff, 'id' | 'name' | 'title' | 'service_ids'>
interface Page { business: Shop; today: string; services: Service[]; staff: Person[] }

export default function Book() {
  const { slug } = useParams()
  const { data, error, reload } = useLoad(slug!, () => api<Page>(`/p/${slug}`))
  if (!data) return <Loading error={error} retry={reload} />
  return <Booker slug={slug!} page={data} />
}

function Booker({ slug, page }: { slug: string; page: Page }) {
  const lang = useLanguage()
  const { t, locale } = lang
  const go = useNavigate()
  const shop = page.business
  const [step, setStep] = useState(0)
  const [service, setService] = useState<Service | null>(null)
  const [person, setPerson] = useState<Person | null>(null)
  const [time, setTime] = useState<{ date: string; start: number } | null>(null)
  const [form, setForm] = useState({ name: '', phone: '', email: '', note: '', website: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)

  // Move focus and view to the new step, so keyboard and screen reader users follow along.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    heading.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }, [step])

  const people = service ? page.staff.filter((p) => p.service_ids.includes(service.id)) : []
  const price = (n: number) => (n ? fmtMoney(n, shop.currency) : t.free)

  function pickService(s: Service) {
    const can = page.staff.filter((p) => p.service_ids.includes(s.id))
    setService(s)
    setPerson(can.length === 1 ? can[0] : null)
    setTime(null)
    setError('')
    setStep(can.length === 1 ? 2 : 1)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || !service || !time) return
    setBusy(true)
    setError('')
    try {
      const r = await api<{ token: string }>(`/p/${slug}/book`, 'POST', { ...form, service: service.id, staff: person?.id ?? null, ...time })
      go(`/m/${r.token}?new=1`)
    } catch (err) {
      setError(errorText(err))
      if (err instanceof ApiError && err.status === 409) {
        setTime(null)
        setVersion((v) => v + 1)
        setStep(2)
      }
      setBusy(false)
    }
  }

  const categories = [...new Set(page.services.map((s) => s.category))]
  const titles = [t.chooseService, t.choosePerson, t.chooseTime, t.yourDetails]
  const field = (name: keyof typeof form, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input name={name} value={form[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} {...props} />
  )

  return (
    <ShopPage shop={shop} lang={lang}>
      {!page.services.length ? <p className="empty">{t.noServices}</p> : (
        <>
          <ol className="steps">
            {t.step.map((s, i) => <li key={i} aria-current={i === step ? 'step' : undefined} className={i < step ? 'past' : ''}>{s}</li>)}
          </ol>
          {service && step > 0 && (
            <div className="so-far">
              <button className="icon-btn" aria-label={t.back} onClick={() => { setError(''); setStep(step === 2 && people.length === 1 ? 0 : step - 1) }}><Icon name="left" /></button>
              <p>
                <strong>{service.name}</strong>{person && ` ${t.with} ${person.name}`}<br />
                <span className="muted">
                  {fmtDuration(service.duration)}, {price(service.price)}
                  {time && step === 3 && `, ${fmtDate(time.date, undefined, locale)} ${fmtTime(time.start)}`}
                </span>
              </p>
            </div>
          )}
          <h2 ref={heading} tabIndex={-1}>{titles[step]}</h2>
          {error && <p className="error" role="alert">{error}</p>}

          {step === 0 && categories.map((cat) => (
            <section key={cat} className="service-group">
              {cat && categories.length > 1 && <h3>{cat}</h3>}
              {page.services.filter((s) => s.category === cat).map((s) => (
                <button key={s.id} className="choice" onClick={() => pickService(s)}>
                  <span><strong>{s.name}</strong><small>{fmtDuration(s.duration)}</small></span>
                  <b>{price(s.price)}</b>
                </button>
              ))}
            </section>
          ))}

          {step === 1 && (
            <div className="service-group">
              <button className="choice" onClick={() => { setPerson(null); setTime(null); setStep(2) }}>
                <span><strong>{t.anyone}</strong><small>{t.anyoneHint}</small></span><Icon name="right" />
              </button>
              {people.map((p) => (
                <button key={p.id} className="choice" onClick={() => { setPerson(p); setTime(null); setStep(2) }}>
                  <span><strong>{p.name}</strong><small>{p.title}</small></span><Icon name="right" />
                </button>
              ))}
            </div>
          )}

          {step === 2 && service && (
            <TimeStep lang={lang} today={page.today} maxDays={shop.max_days} value={time} version={version}
              url={`/p/${slug}/slots?service=${service.id}${person ? `&staff=${person.id}` : ''}`}
              onPick={(v) => { setTime(v); setError(''); setStep(3) }} />
          )}

          {step === 3 && (
            <form className="form" onSubmit={submit}>
              <Field label={t.name}>{field('name', { required: true, minLength: 2, maxLength: 80, autoComplete: 'name' })}</Field>
              <Field label={t.phone} hint={t.phoneHint}>{field('phone', { required: true, type: 'tel', minLength: 7, maxLength: 25, autoComplete: 'tel' })}</Field>
              <Field label={t.email}>{field('email', { type: 'email', maxLength: 120, autoComplete: 'email' })}</Field>
              <Field label={t.note}>
                <textarea rows={2} maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </Field>
              <div className="trap" aria-hidden="true">{field('website', { tabIndex: -1, autoComplete: 'off' })}</div>
              <button className="btn primary big" disabled={busy}>{busy ? t.saving : t.confirm}</button>
            </form>
          )}
        </>
      )}
    </ShopPage>
  )
}
