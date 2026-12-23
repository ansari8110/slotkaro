import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router'
import type { Booking } from '../../shared/types'
import { api, ApiError } from '../api'
import { Dialog, errorText, Icon, type IconName, Loading, Logo, useToast } from '../ui'
import { BookingDialog, NewBookingDialog } from './BookingDialogs'
import Calendar from './Calendar'
import Customers from './Customers'
import Reminders from './Reminders'
import Reports from './Reports'
import Services from './Services'
import Settings from './Settings'
import Share from './Share'
import { type Me, type Store, StoreContext } from './store'
import Team from './Team'
import Today from './Today'

const nav: [string, string, IconName][] = [
  ['', 'Today', 'today'],
  ['calendar', 'Calendar', 'calendar'],
  ['customers', 'Customers', 'people'],
  ['reminders', 'Reminders', 'bell'],
  ['reports', 'Reports', 'chart'],
  ['share', 'Share link', 'share'],
  ['services', 'Services', 'scissors'],
  ['team', 'Team', 'team'],
  ['settings', 'Settings', 'gear'],
]

export default function Dashboard() {
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [booking, setBooking] = useState<Booking | null>(null)
  const [draft, setDraft] = useState<Parameters<Store['newBooking']>[0] | null>(null)
  const [more, setMore] = useState(false)
  const go = useNavigate()
  const { pathname } = useLocation()
  const toast = useToast()

  const reload = useCallback(async () => {
    try {
      setMe(await api<Me>('/app/me'))
      setError('')
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) go('/login', { replace: true })
      else setError(errorText(e))
    }
  }, [go])
  useEffect(() => void reload(), [reload])
  useEffect(() => {
    document.title = me ? `${me.business.name}, SlotKaro` : 'SlotKaro'
  }, [me])
  useEffect(() => {
    setMore(false)
    window.scrollTo({ top: 0 })
  }, [pathname])

  // Look for new online bookings every minute while the page is visible.
  const seen = useRef(Date.now())
  const today = me?.today
  useEffect(() => {
    if (!today) return
    const id = setInterval(async () => {
      if (document.hidden) return
      setVersion((v) => v + 1)
      const list = await api<Booking[]>(`/app/bookings?from=${today}&to=${new Date(Date.parse(today) + 180 * 864e5).toISOString().slice(0, 10)}`).catch(() => [])
      const fresh = list.filter((b) => b.source === 'online' && b.status === 'confirmed' && b.created_at > seen.current)
      if (fresh.length) {
        seen.current = Math.max(...fresh.map((b) => b.created_at))
        toast(fresh.length === 1 ? `New booking: ${fresh[0].cust_name}, ${fresh[0].service_name}` : `${fresh.length} new bookings`)
      }
      // After midnight this moves "today" forward.
      void reload()
    }, 60_000)
    return () => clearInterval(id)
  }, [today, reload, toast])

  if (!me) return <Loading error={error || undefined} retry={reload} />

  const store: Store = {
    ...me, reload, version, bump: () => setVersion((v) => v + 1), openBooking: setBooking, newBooking: (d) => setDraft(d ?? {}),
  }
  const signOut = async () => {
    await api('/auth/logout', 'POST').catch(() => {})
    go('/')
  }
  const link = ([to, label, icon]: (typeof nav)[number]) => (
    <NavLink key={to} to={`/app${to && `/${to}`}`} end><Icon name={icon} /><span>{label}</span></NavLink>
  )

  return (
    <StoreContext value={store}>
      <div className="dash">
        <aside className="side">
          <Link to="/app"><Logo /></Link>
          <button className="btn primary" onClick={() => setDraft({})}><Icon name="plus" />New booking</button>
          <nav aria-label="Main">{nav.map(link)}</nav>
          <button className="link" onClick={signOut}>Sign out</button>
        </aside>
        <main className="content">
          {me.business.is_demo && (
            <p className="demo-note">Sample salon, only for you. It is deleted after 24 hours. <Link to="/signup">Create your own free account</Link></p>
          )}
          <Routes>
            <Route index element={<Today />} />
            <Route path="calendar" element={<Calendar />} />
            <Route path="customers" element={<Customers />} />
            <Route path="reminders" element={<Reminders />} />
            <Route path="reports" element={<Reports />} />
            <Route path="share" element={<Share />} />
            <Route path="services" element={<Services />} />
            <Route path="team" element={<Team />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Routes>
        </main>
        <nav className="bottom" aria-label="Main">
          {link(nav[0])}
          {link(nav[1])}
          <button className="add" aria-label="New booking" onClick={() => setDraft({})}><Icon name="plus" /></button>
          {link(nav[2])}
          <button onClick={() => setMore(true)}><Icon name="more" /><span>More</span></button>
        </nav>
      </div>
      {more && (
        <Dialog title={me.business.name} onClose={() => setMore(false)}>
          <nav className="more">{nav.slice(3).map(link)}</nav>
          <button className="link" onClick={signOut}>Sign out</button>
        </Dialog>
      )}
      {booking && <BookingDialog booking={booking} onClose={() => setBooking(null)} />}
      {draft && <NewBookingDialog start={draft} onClose={() => setDraft(null)} />}
    </StoreContext>
  )
}
