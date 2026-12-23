import { app } from './app'
import { migrate } from './db'
import { sendDueReminders } from './mail'
import type { Env } from './util'

export default {
  fetch: app.fetch,
  async scheduled(_event, env) {
    await migrate(env.DB)
    const now = Date.now()
    await env.DB.batch([
      env.DB.prepare('DELETE FROM businesses WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM resets WHERE expires_at < ?').bind(now),
      env.DB.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(now),
    ])
    const sent = await sendDueReminders(env, now)
    if (sent) console.log(`sent ${sent} reminders`)
  },
} satisfies ExportedHandler<Env>
