import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { authApi } from './auth'
import { migrate } from './db'
import { demoApi } from './demo'
import { ownerApi } from './owner'
import { publicApi } from './public'
import type { App } from './util'

export const app = new Hono<App>().basePath('/api')

app.onError((e, c) => {
  if (e instanceof HTTPException) return c.json({ error: e.message }, e.status)
  console.error(e)
  return c.json({ error: 'Something went wrong on our side. Please try again.' }, 500)
})
app.notFound((c) => c.json({ error: 'Not found' }, 404))

app.use(async (c, next) => {
  if (c.req.method !== 'GET') {
    // Another site must not be able to act with a signed-in owner's cookie.
    const origin = c.req.header('Origin')
    if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: 'Not allowed from another site.' }, 403)
    if (Number(c.req.header('Content-Length') ?? 0) > 100_000) return c.json({ error: 'That is too much data.' }, 400)
  }
  await migrate(c.env.DB)
  await next()
  c.header('Cache-Control', 'no-store')
})

app.route('/auth', authApi)
app.route('/demo', demoApi)
app.route('/app', ownerApi)
app.route('/', publicApi)
