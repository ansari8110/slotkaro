import { Link, useNavigate } from 'react-router'
import { api } from '../api'
import { Logo, useAction } from '../ui'

const sheet = [
  { name: 'Meera', items: [[0, 3, 'Haircut', 'Aarti'], [4, 4, 'Hair spa', 'Rohan'], [9, 3, 'Haircut', 'Sana']] },
  { name: 'Kabir', items: [[1, 5, 'Hair colour', 'Priya'], [7, 3, 'Haircut', 'Dev']] },
  { name: 'Zoya', items: [[0, 4, 'Facial', 'Neha'], [5, 1, 'Threading', 'Kavya'], [7, 5, 'Manicure', 'Ritu']] },
] as const

export default function Landing() {
  const go = useNavigate()
  const { busy, run } = useAction()
  const demo = () => run(async () => {
    await api('/demo', 'POST')
    go('/app')
  })
  return (
    <div className="landing">
      <header className="top">
        <Logo />
        <nav>
          <Link to="/login">Sign in</Link>
          <Link className="btn primary" to="/signup">Create free account</Link>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div>
            <h1>Stop answering “kal ka time hai?” all day.</h1>
            <p>
              Share one link. Customers see your real free times and book by themselves. You see the whole day in one
              calendar. Made for salons, clinics and tutors.
            </p>
            <div className="row">
              <button className="btn primary big" onClick={demo} disabled={busy}>{busy ? 'Opening demo…' : 'Try the live demo'}</button>
              <Link className="btn big" to="/signup">Create free account</Link>
            </div>
            <p className="muted small">The demo opens a sample salon that only you can see. No sign-up.</p>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="mini-sheet">
              {sheet.map((col) => (
                <div className="mini-col" key={col.name}>
                  <b>{col.name}</b>
                  {col.items.map(([row, len, what, who]) => (
                    <i key={row} className={len === 1 ? 'short' : ''} style={{ gridRow: `${row + 2} / span ${len}` }}><strong>{what}</strong>{len > 1 && who}</i>
                  ))}
                </div>
              ))}
            </div>
            <div className="ticket mini">
              <div className="ticket-main"><span>Fri, 15 Jan</span><strong>4:30 PM</strong><span>Haircut with Meera</span></div>
              <div className="ticket-stub"><span>Booked</span><b>K7M2QX</b></div>
            </div>
          </div>
        </section>

        <section className="how">
          <h2>Ready in about five minutes</h2>
          <ol>
            <li><h3>Tell us what you do</h3><p>Pick salon, clinic or tutor. Common services, prices and hours are filled in, so you only correct them.</p></li>
            <li><h3>Share your link</h3><p>Send it on WhatsApp, add it to Instagram, or print the QR code for your counter.</p></li>
            <li><h3>Open your day</h3><p>New bookings appear by themselves. Mark who came, and send reminders with one tap.</p></li>
          </ol>
        </section>

        <section className="facts">
          <h2>What you get</h2>
          <dl>
            <div><dt>No double bookings</dt><dd>If two people tap the same time together, one gets it and the other is asked to pick again.</dd></div>
            <div><dt>Hindi and English</dt><dd>Customers switch the language of your booking page themselves. They need no app and no account.</dd></div>
            <div><dt>Fewer missed visits</dt><dd>WhatsApp reminders are written for you. Customers also get a calendar alert on their phone.</dd></div>
            <div><dt>Works for a team</dt><dd>Each person has their own services, hours and leave. “Anyone” shares the work evenly.</dd></div>
            <div><dt>Customers can change plans</dt><dd>They move or cancel from their own link, up to the limit you set.</dd></div>
            <div><dt>Clear numbers</dt><dd>See earnings, busy days, top services and missed visits. Download everything as a spreadsheet file.</dd></div>
          </dl>
        </section>

        <section className="closing">
          <h2>See it with a full calendar first</h2>
          <button className="btn big light" onClick={demo} disabled={busy}>{busy ? 'Opening demo…' : 'Try the live demo'}</button>
        </section>
      </main>
      <footer className="foot">
        <Logo />
        <span>Built by <a href="https://github.com/ansari8110">Mohd Faisal Ansari</a></span>
      </footer>
    </div>
  )
}
