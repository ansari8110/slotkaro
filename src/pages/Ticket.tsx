import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { fmtDate, fmtMoney, fmtTime, localNow } from '../../shared/time'
import type { Booking } from '../../shared/types'
import { api } from '../api'
import { useLanguage } from '../i18n'
import { download, errorText, Loading, useLoad, whatsapp } from '../ui'
import { type Shop, ShopPage, TimeStep } from './shared'

type TicketData = Pick<Booking, 'code' | 'token' | 'service_id' | 'service_name' | 'staff_id' | 'staff_name' | 'cust_name'
  | 'price' | 'date' | 'start_min' | 'end_min' | 'start_utc' | 'status'> & { can_change: boolean; business: Shop }

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '')

function calendarFile(k: TicketData): string {
  const safe = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n')
  const link = `${location.origin}/m/${k.token}`
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SlotKaro//EN', 'BEGIN:VEVENT',
    `UID:${k.code}-${k.start_utc}@slotkaro`, `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(k.start_utc)}`, `DTEND:${stamp(k.start_utc + (k.end_min - k.start_min) * 60_000)}`,
    `SUMMARY:${safe(`${k.service_name}, ${k.business.name}`)}`, `LOCATION:${safe(k.business.address)}`,
    `DESCRIPTION:${safe(`With ${k.staff_name}. Booking code ${k.code}. ${link}`)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', `DESCRIPTION:${safe(k.service_name)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n')
}

export default function Ticket() {
  const { token } = useParams()
  const [params] = useSearchParams()
  const lang = useLanguage()
  const { t, locale } = lang
  const { data, error, reload } = useLoad(token!, () => api<TicketData>(`/m/${token}`))
  const [mode, setMode] = useState<'view' | 'move' | 'cancel'>('view')
  const [time, setTime] = useState<{ date: string; start: number } | null>(null)
  const [moved, setMoved] = useState(false)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  if (!data) return <Loading error={error} retry={reload} />

  const k = data
  const shop = k.business
  const past = k.status === 'confirmed' && k.start_utc < Date.now()
  const title = k.status === 'cancelled' ? t.cancelled : k.status === 'done' ? t.done : k.status === 'no_show' ? t.missed
    : moved ? t.moved : params.get('new') ? t.booked : t.yourBooking

  async function act(work: () => Promise<unknown>) {
    setBusy(true)
    setProblem('')
    try {
      await work()
      await reload()
      setMode('view')
      setTime(null)
      return true
    } catch (e) {
      setProblem(errorText(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  const google = `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE', text: `${k.service_name}, ${shop.name}`, location: shop.address,
    dates: `${stamp(k.start_utc)}/${stamp(k.start_utc + (k.end_min - k.start_min) * 60_000)}`,
    details: `Booking code ${k.code}. ${location.origin}/m/${k.token}`,
  })}`

  return (
    <ShopPage shop={shop} lang={lang}>
      <h2>{title}</h2>
      <article className={`ticket ${k.status === 'cancelled' ? 'void' : ''}`}>
        <div className="ticket-main">
          <span>{fmtDate(k.date, { weekday: 'long', day: 'numeric', month: 'long' }, locale)}</span>
          <strong>{fmtTime(k.start_min)}</strong>
          <span>{k.service_name} {t.with} {k.staff_name}</span>
          <span>{k.cust_name}{k.price > 0 && `, ${fmtMoney(k.price, shop.currency)}`}</span>
        </div>
        <div className="ticket-stub"><span>{t.code}</span><b>{k.code}</b></div>
      </article>
      {problem && <p className="error" role="alert">{problem}</p>}

      {mode === 'move' && (
        <>
          <TimeStep lang={lang} today={localNow(shop.tz).date} maxDays={shop.max_days} value={time} onPick={setTime} url={`/m/${k.token}/slots`} />
          <div className="row sticky">
            <button className="btn primary" disabled={!time || busy}
              onClick={async () => setMoved(await act(() => api(`/m/${k.token}/move`, 'POST', time)))}>
              {t.saveTime}{time && `: ${fmtDate(time.date, { day: 'numeric', month: 'short' }, locale)}, ${fmtTime(time.start)}`}
            </button>
            <button className="btn" onClick={() => { setMode('view'); setTime(null) }}>{t.back}</button>
          </div>
        </>
      )}
      {mode === 'cancel' && (
        <div className="panel">
          <p>{t.cancelAsk}</p>
          <div className="row">
            <button className="btn danger" disabled={busy} onClick={() => act(() => api(`/m/${k.token}/cancel`, 'POST'))}>{t.yesCancel}</button>
            <button className="btn" onClick={() => setMode('view')}>{t.keepIt}</button>
          </div>
        </div>
      )}
      {mode === 'view' && (
        <>
          {k.status === 'confirmed' && !past && (
            <>
              <p className="muted">{t.keep}</p>
              <div className="row">
                <button className="btn primary" onClick={() => download('booking.ics', 'text/calendar', calendarFile(k))}>{t.addCal}</button>
                <a className="btn" href={google} target="_blank" rel="noreferrer">{t.google}</a>
              </div>
            </>
          )}
          <div className="row">
            {shop.phone && !shop.is_demo && (
              <>
                <a className="btn" href={whatsapp(shop.phone, `${shop.name}, ${t.code} ${k.code}: `, shop.country_code)} target="_blank" rel="noreferrer">{t.message}</a>
                <a className="btn" href={`tel:${shop.phone.replace(/[^\d+]/g, '')}`}>{t.call}</a>
              </>
            )}
            {shop.address && <a className="btn" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name}, ${shop.address}`)}`} target="_blank" rel="noreferrer">{t.map}</a>}
          </div>
          {k.can_change ? (
            <div className="row quiet">
              <button className="link" onClick={() => { setMoved(false); setMode('move') }}>{t.move}</button>
              <button className="link" onClick={() => setMode('cancel')}>{t.cancel}</button>
            </div>
          ) : k.status === 'confirmed' && !past ? <p className="muted">{t.tooLate}</p>
            : <Link className="btn primary" to={`/b/${shop.slug}`}>{t.again}</Link>}
        </>
      )}
    </ShopPage>
  )
}
