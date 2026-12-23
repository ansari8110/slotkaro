import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { fmtTime } from '../shared/time'
import type { WeekHours } from '../shared/types'

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.')

/** Loads data when `key` changes. `reload` fetches again and keeps the old data on screen meanwhile. */
export function useLoad<T>(key: string | null, load: () => Promise<T>) {
  const [state, set] = useState<{ key: string | null; data?: T; error?: string }>({ key: null })
  const latest = useRef(0)
  const fn = useRef(load)
  fn.current = load
  const reload = useCallback(async () => {
    if (key === null) return
    const run = ++latest.current
    try {
      const data = await fn.current()
      if (run === latest.current) set({ key, data })
    } catch (e) {
      if (run === latest.current) set((s) => ({ key, data: s.key === key ? s.data : undefined, error: errorText(e) }))
    }
  }, [key])
  useEffect(() => void reload(), [reload])
  const fresh = state.key === key
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, reload }
}

const ToastContext = createContext<(text: string, bad?: boolean) => void>(() => {})
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ text: string; bad?: boolean; id: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const show = useCallback((text: string, bad?: boolean) => setToast({ text, bad, id: Date.now() }), [])
  useEffect(() => {
    if (!toast) return
    // The popover layer keeps the message above any open dialog.
    box.current?.showPopover?.()
    const t = setTimeout(() => setToast(null), toast.bad ? 6000 : 3500)
    return () => clearTimeout(t)
  }, [toast])
  return (
    <ToastContext value={show}>
      {children}
      <div aria-live="polite">
        {toast && (
          <div key={toast.id} ref={box} popover="manual" className={`toast ${toast.bad ? 'bad' : ''}`}>
            {toast.text}
          </div>
        )}
      </div>
    </ToastContext>
  )
}

/** Runs an action once at a time, and shows its error as a toast. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const run = async (work: () => Promise<unknown>, done?: string) => {
    if (busy) return
    setBusy(true)
    try {
      await work()
      if (done) toast(done)
    } catch (e) {
      toast(errorText(e), true)
    } finally {
      setBusy(false)
    }
  }
  return { busy, run }
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog-body">
        <header className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

export function Loading({ error, retry }: { error?: string; retry?: () => void }) {
  if (error)
    return (
      <div className="empty">
        <p>{error}</p>
        {retry && <button className="btn" onClick={retry}>Try again</button>}
      </div>
    )
  return <div className="loading" role="status" aria-label="Loading"><i /><i /><i /></div>
}

const paths = {
  close: 'M6 6l12 12M18 6L6 18',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  today: 'M4 6h16M4 12h10M4 18h13',
  calendar: 'M5 6h14v14H5zM5 11h14M9 3v5M15 3v5',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.5 2.5-5.5 6-5.5s6 2 6 5.5M16 5a3 3 0 0 1 0 6M18 15c2 .8 3 2.5 3 5',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  chart: 'M5 20V11M12 20V4M19 20v-6',
  scissors: 'M4 7h16M4 12h16M4 17h9',
  team: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.5-6 8-6s8 2 8 6',
  gear: 'M4 8h9M17 8h3M4 16h3M11 16h9M15 5.5v5M9 13.5v5',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
} as const
export type IconName = keyof typeof paths

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  )
}

export function Logo() {
  return (
    <span className="logo">
      <img src="/icon.svg" alt="" width="28" height="28" />
      SlotKaro
    </span>
  )
}

const toInput = (m: number) => (m >= 1440 ? '23:59' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
export function fromInput(v: string): number {
  const [h, m] = v.split(':').map(Number)
  return h * 60 + m
}
export function TimeInput({ value, onChange, label }: { value: number; onChange: (m: number) => void; label: string }) {
  return (
    <input type="time" step={300} required value={toInput(value)} aria-label={label}
      onChange={(e) => e.target.value && onChange(fromInput(e.target.value))} />
  )
}

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function HoursEditor({ value, onChange }: { value: WeekHours; onChange: (h: WeekHours) => void }) {
  const set = (day: number, windows: [number, number][]) => onChange(value.map((w, i) => (i === day ? windows : w)))
  return (
    <div className="hours">
      {[1, 2, 3, 4, 5, 6, 0].map((d) => {
        const windows = value[d]
        return (
          <div className="hours-row" key={d}>
            <label className="check">
              <input type="checkbox" checked={windows.length > 0} onChange={(e) => set(d, e.target.checked ? [[600, 1140]] : [])} />
              {DAYS[d]}
            </label>
            <div className="hours-windows">
              {!windows.length && <span className="muted">Closed</span>}
              {windows.map((w, i) => (
                <span className="hours-window" key={i}>
                  <TimeInput label={`${DAYS[d]} opens`} value={w[0]} onChange={(m) => set(d, windows.map((x, j) => (j === i ? [m, x[1]] : x)))} />
                  to
                  <TimeInput label={`${DAYS[d]} closes`} value={w[1]} onChange={(m) => set(d, windows.map((x, j) => (j === i ? [x[0], m] : x)))} />
                  {windows.length > 1 && (
                    <button type="button" className="icon-btn small" aria-label="Remove these hours" onClick={() => set(d, windows.filter((_, j) => j !== i))}>
                      <Icon name="close" />
                    </button>
                  )}
                </span>
              ))}
              {windows.length === 1 && windows[0][1] - windows[0][0] >= 180 && (
                <button type="button" className="link" onClick={() => {
                  const [a, b] = windows[0]
                  const mid = Math.round((a + b) / 2 / 60) * 60
                  set(d, [[a, mid], [Math.min(mid + 60, b - 30), b]])
                }}>
                  Add a break
                </button>
              )}
            </div>
          </div>
        )
      })}
      <button type="button" className="link" onClick={() => onChange(value.map((w, i) => (i === 0 || !w.length ? w : value[1])))}>
        Use Monday's hours on every open day
      </button>
    </div>
  )
}

/** Groups start times the way people talk about a day. */
export function SlotPicker({ slots, value, onPick, names = ['Morning', 'Afternoon', 'Evening'] }: {
  slots: number[]; value: number | null; onPick: (m: number) => void; names?: string[]
}) {
  const groups = [slots.filter((s) => s < 720), slots.filter((s) => s >= 720 && s < 1020), slots.filter((s) => s >= 1020)]
  return (
    <div className="slot-groups">
      {groups.map((g, i) => g.length > 0 && (
        <div key={i}>
          <h4>{names[i]}</h4>
          <div className="slots">
            {g.map((s) => (
              <button type="button" key={s} className="slot" aria-pressed={value === s} onClick={() => onPick(s)}>{fmtTime(s)}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export async function copy(text: string): Promise<void> {
  await navigator.clipboard.writeText(text)
}

/** WhatsApp chat link. A local number without "+" gets the country code. */
export function whatsapp(phone: string, text: string, countryCode = ''): string {
  let d = phone.replace(/\D/g, '')
  if (!phone.trim().startsWith('+') && d.replace(/^0+/, '').length <= 10) d = countryCode + d.replace(/^0+/, '')
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`
}

export function download(name: string, type: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
