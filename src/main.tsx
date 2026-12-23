import '@fontsource-variable/bricolage-grotesque'
import '@fontsource/hind/400.css'
import '@fontsource/hind/500.css'
import '@fontsource/hind/600.css'
import './style.css'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { Loading, Logo, ToastProvider } from './ui'

const Landing = lazy(() => import('./pages/Landing'))
const Account = lazy(() => import('./pages/Account'))
const Book = lazy(() => import('./pages/Book'))
const Ticket = lazy(() => import('./pages/Ticket'))
const Dashboard = lazy(() => import('./app/Dashboard'))

function Missing() {
  return (
    <main className="center-page">
      <Logo />
      <h1>This page does not exist</h1>
      <p>The link may be old or typed wrong.</p>
      <Link className="btn primary" to="/">Go to the home page</Link>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <BrowserRouter>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route index element={<Landing />} />
            <Route path="signup" element={<Account key="signup" mode="signup" />} />
            <Route path="login" element={<Account key="login" mode="login" />} />
            <Route path="forgot" element={<Account key="forgot" mode="forgot" />} />
            <Route path="b/:slug" element={<Book />} />
            <Route path="m/:token" element={<Ticket />} />
            <Route path="app/*" element={<Dashboard />} />
            <Route path="*" element={<Missing />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ToastProvider>
  </StrictMode>,
)
