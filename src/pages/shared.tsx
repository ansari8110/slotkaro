import { type CSSProperties, type ReactNode, useEffect, useState } from 'react'
import { addDays, fmtDate, fmtTime, weekday } from '../../shared/time'
import type { Business, FreeSlot } from '../../shared/types'
import { api } from '../api'
import type { useLanguage } from '../i18n'
import { DAYS, Icon, Loading, SlotPicker, useLoad } from '../ui'

export type Shop = Omit<Business, 'id' | 'buffer' | 'slot_step' | 'min_notice'>
type Lang = ReturnType<typeof useLanguage>

/** Frame of every page a customer sees, in the colour of the business. */
export function ShopPage({ shop, lang, children }: { shop: Shop; lang: Lang; children: ReactNode }) {
  const { t, locale } = lang
  useEffect(() => {
    document.title = shop.name
    document.documentElement.lang = lang.lang
  }, [shop.name, lang.lang])
  return (
    <div className="shop" style={{ '--accent': shop.accent } as CSSProperties}>
      {shop.is_demo && <p className="demo-note">{t.demo}</p>}
      <header className="shop-head">
        <div>
          <h1>{shop.name}</h1>
          {shop.about && <p>{shop.about}</p>}
          {shop.address && <p className="muted">{shop.address}</p>}
        </div>
        <button className="btn small" onClick={lang.toggle} lang={lang.lang === 'hi' ? 'en' : 'hi'}>{t.other}</button>
      </header>
      <main>{children}</main>
      <footer className="shop-foot">
        <details>
          <summary>{t.hours}</summary>
          <table>
            <tbody>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <tr key={d}>
                  {/* 3 January 2027 is a Sunday, so adding d lands on that weekday. */}
                  <th>{lang.lang === 'hi' ? fmtDate(addDays('2027-01-03', d), { weekday: 'long' }, locale) : DAYS[d]}</th>
                  <td>{shop.hours[d].map(([a, b]) => `${fmtTime(a)} – ${fmtTime(b)}`).join(', ') || t.closed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <a href="/">SlotKaro</a>
      </footer>
    </div>
  )
}

/** Two weeks of days, and the free times of the chosen one. */
export function TimeStep({ url, today, maxDays, value, onPick, lang, version = 0 }: {
  /** Address that returns free slots; `from` is added to it. */
  url: string
  today: string
  maxDays: number
  value: { date: string; start: number } | null
  onPick: (v: { date: string; start: number }) => void
  lang: Lang
  /** Change this to fetch again, for example after a time was taken. */
  version?: number
}) {
  const { t, locale } = lang
  const [from, setFrom] = useState(today)
  const [date, setDate] = useState<string | null>(value?.date ?? null)
  const full = `${url}${url.includes('?') ? '&' : '?'}from=${from}`
  const { data, error, reload } = useLoad(`${full}#${version}`, () => api<Record<string, FreeSlot[]>>(full))
  const firstFree = data && Object.keys(data).find((d) => data[d].length)
  const shown = date && data?.[date] ? date : (firstFree ?? null)
  const lastDay = addDays(today, maxDays)
  const days = Array.from({ length: 14 }, (_, i) => addDays(from, i)).filter((d) => d <= lastDay)

  return (
    <div className="time-step">
      <div className="week-nav">
        <strong>{fmtDate(shown ?? from, { month: 'long', year: 'numeric' }, locale)}</strong>
        <span>
          <button className="icon-btn" aria-label={t.earlier} disabled={from <= today} onClick={() => setFrom(addDays(from, -14))}><Icon name="left" /></button>
          <button className="icon-btn" aria-label={t.later} disabled={addDays(from, 14) > lastDay} onClick={() => setFrom(addDays(from, 14))}><Icon name="right" /></button>
        </span>
      </div>
      <div className="days" style={{ '--lead': (weekday(from) + 6) % 7 } as CSSProperties}>
        {days.map((d) => (
          <button key={d} className="day" aria-pressed={shown === d} disabled={!data?.[d]?.length} onClick={() => setDate(d)}
            aria-label={fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' }, locale)}>
            <small>{fmtDate(d, { weekday: 'short' }, locale)}</small>
            <b>{Number(d.slice(8))}</b>
            <i />
          </button>
        ))}
      </div>
      {!data ? <Loading error={error} retry={reload} />
        : !shown ? <p className="empty">{t.noWeeks}</p>
        : !data[shown].length ? <p className="empty">{t.noDay}</p>
        : <SlotPicker names={t.parts} slots={data[shown].map((s) => s.start)} value={value?.date === shown ? value.start : null}
            onPick={(start) => onPick({ date: shown, start })} />}
    </div>
  )
}
