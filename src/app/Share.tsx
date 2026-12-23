import qrcode from 'qrcode-generator'
import { useMemo } from 'react'
import { copy, download, useToast } from '../ui'
import { useStore } from './store'

export default function Share() {
  const { business } = useStore()
  const toast = useToast()
  const url = `${location.origin}/b/${business.slug}`
  const message = `Book your appointment at ${business.name} online. Pick any free time here: ${url}`
  const svg = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(url)
    q.make()
    return q.createSvgTag({ cellSize: 8, margin: 24, scalable: true })
  }, [url])
  const copyIt = (text: string, done: string) => copy(text).then(() => toast(done), () => toast('Could not copy. Select the text instead.', true))
  return (
    <>
      <header className="page-head"><div><h1>Share your link</h1><p className="muted">Anyone with this link can book a free time.</p></div></header>
      <div className="link-box">
        <a href={url} target="_blank" rel="noreferrer">{url}</a>
        <button className="btn primary" onClick={() => copyIt(url, 'Link copied')}>Copy link</button>
      </div>
      <div className="two">
        <section className="panel form">
          <h2>On WhatsApp</h2>
          <p>{message}</p>
          <div className="row">
            <a className="btn primary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">Send on WhatsApp</a>
            <button className="btn" onClick={() => copyIt(message, 'Message copied')}>Copy message</button>
          </div>
        </section>
        <section className="panel form">
          <h2>At your counter</h2>
          <p>Print this code. Customers scan it to book their next visit.</p>
          {/* The library builds this SVG from the link only. */}
          <div className="qr" role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: svg }} />
          <div><button className="btn" onClick={() => download(`${business.slug}-qr.svg`, 'image/svg+xml', svg)}>Download QR code</button></div>
        </section>
      </div>
    </>
  )
}
