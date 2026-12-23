# SlotKaro: online booking for salons, clinics and tutors

Any small business can sign up, check its services and hours, and share one booking link. Customers pick a free time themselves, in Hindi or English, with no app and no account. The owner sees the whole day in one calendar.

![Booking on a phone, and the owner's calendar](docs/screenshots/cover.png)

## Features

**For customers**
- Pick a service, a person (or "anyone who is free") and a time. Only times that are really free are shown.
- Get a ticket page with a booking code, a phone calendar alert, directions and a WhatsApp button
- Move or cancel from the same page, up to the limit the business sets

**For the business**
- Sign up as a salon, clinic or tutor and start with common services, prices and hours filled in
- Today list, day calendar with one column per person, and week view
- Add phone and walk-in bookings, mark visits as done or missed, block holidays, leave and breaks
- Customer list with visit history, missed visits and private notes
- One-tap WhatsApp reminders with the message already written, and automatic emails if you add a key
- Reports for 7, 30 or 90 days, with CSV download
- Share page with a link, a WhatsApp message and a QR code to print

**Try it without signing up:** the demo button makes a private sample salon for each visitor and deletes it after 24 hours.

## How it works

| Part | Built with |
|---|---|
| Screens | React 19, TypeScript, React Router, Vite, plain CSS |
| API | Hono on Cloudflare Workers, Zod for input checks |
| Database | Cloudflare D1 (SQLite) |
| Reminders | Workers cron every 15 minutes, Resend for email |

- **No double bookings.** The check for a clash and the insert are a single SQL statement. A test sends 8 bookings for the same slot at once, and exactly one succeeds.
- **Businesses are kept apart.** Every owner query includes the id of the signed-in business, and tests try to reach another business's data.
- **Passwords never reach the server.** The browser runs 600,000 rounds of PBKDF2 first. The server salts and hashes the result again.
- **Time zones.** Free times are worked out in the time zone of the business, including daylight saving.
- **Set-up is automatic.** Database tables are created on the first request.

## Run it

You need Node 22 or newer.

```bash
npm install
npm run dev    # http://localhost:5173
npm test       # logic tests, and API tests against a local D1 database
```

## Deploy to Cloudflare

```bash
npx wrangler login
npm run deploy   # the first run also creates the D1 database
```

Or connect this repository under Workers & Pages in the Cloudflare dashboard, with `npm run build` as the build command and `npx wrangler deploy` as the deploy command.

### Turn on emails (optional)

Emails confirm bookings, remind customers a day before, tell the owner about new bookings, and reset passwords. Without them there is no "forgot password" option. You need a [Resend](https://resend.com) account with a verified domain.

```bash
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put MAIL_FROM   # SlotKaro <hello@your-domain.com>
npx wrangler secret put APP_URL     # the address of your site
```

## Folders

```
shared/   free-time logic, time zones and types, used by both sides
worker/   API, sign-in, reminders and database schema
src/      screens: pages/ for customers, app/ for the owner
test/     tests
```

---

Built by **Mohd Faisal Ansari** ([@ansari8110](https://github.com/ansari8110)).
