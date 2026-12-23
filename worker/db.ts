/** Schema changes in order. Never edit one that has shipped: add a new entry at the end. */
const migrations: string[][] = [
  [
    `CREATE TABLE businesses (
      id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, kind TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '',
      accent TEXT NOT NULL DEFAULT '#2b3fd6', tz TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      currency TEXT NOT NULL DEFAULT 'INR', country_code TEXT NOT NULL DEFAULT '91',
      hours TEXT NOT NULL, slot_step INTEGER NOT NULL DEFAULT 15, min_notice INTEGER NOT NULL DEFAULT 60,
      max_days INTEGER NOT NULL DEFAULT 30, cancel_hours INTEGER NOT NULL DEFAULT 2,
      buffer INTEGER NOT NULL DEFAULT 0, is_demo INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER, created_at INTEGER NOT NULL)`,
    `CREATE TABLE users (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, salt TEXT NOT NULL,
      hash TEXT NOT NULL, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL)`,
    `CREATE INDEX users_business ON users(business_id)`,
    `CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL)`,
    `CREATE INDEX sessions_user ON sessions(user_id)`,
    `CREATE TABLE resets (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE services (
      id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', duration INTEGER NOT NULL,
      price INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX services_business ON services(business_id)`,
    `CREATE TABLE staff (
      id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', hours TEXT,
      active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX staff_business ON staff(business_id)`,
    `CREATE TABLE staff_services (
      staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
      service_id TEXT NOT NULL REFERENCES services(id) ON DELETE CASCADE,
      PRIMARY KEY (staff_id, service_id)) WITHOUT ROWID`,
    `CREATE TABLE time_off (
      id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      staff_id TEXT REFERENCES staff(id) ON DELETE CASCADE, date_from TEXT NOT NULL, date_to TEXT NOT NULL,
      start_min INTEGER NOT NULL, end_min INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX time_off_business ON time_off(business_id, date_to)`,
    `CREATE TABLE customers (
      id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, UNIQUE (business_id, phone))`,
    `CREATE TABLE bookings (
      id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      code TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
      service_id TEXT NOT NULL, service_name TEXT NOT NULL, staff_id TEXT NOT NULL,
      customer_id TEXT NOT NULL, cust_name TEXT NOT NULL, cust_phone TEXT NOT NULL,
      cust_email TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL,
      date TEXT NOT NULL, start_min INTEGER NOT NULL, end_min INTEGER NOT NULL, block_end INTEGER NOT NULL,
      start_utc INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed', source TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '', reminded_at INTEGER, created_at INTEGER NOT NULL)`,
    `CREATE INDEX bookings_day ON bookings(business_id, date)`,
    `CREATE INDEX bookings_staff_day ON bookings(staff_id, date)`,
    `CREATE INDEX bookings_customer ON bookings(customer_id)`,
    `CREATE INDEX bookings_due ON bookings(start_utc) WHERE reminded_at IS NULL AND status = 'confirmed'`,
    `CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  ],
]

const ready = new WeakMap<D1Database, Promise<void>>()

/** Brings the database up to date. Runs once per Worker instance. */
export function migrate(db: D1Database): Promise<void> {
  let p = ready.get(db)
  if (!p) {
    p = run(db)
    ready.set(db, p)
    p.catch(() => ready.delete(db))
  }
  return p
}

async function version(db: D1Database): Promise<number> {
  return (await db.prepare('SELECT MAX(version) AS v FROM schema_version').first<{ v: number | null }>())?.v ?? 0
}

async function run(db: D1Database): Promise<void> {
  await db.prepare('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY)').run()
  for (let v = await version(db); v < migrations.length; v++) {
    try {
      // A batch is one transaction, so a step is applied in full or not at all.
      await db.batch([
        db.prepare('INSERT INTO schema_version (version) VALUES (?)').bind(v + 1),
        ...migrations[v].map((s) => db.prepare(s)),
      ])
    } catch (e) {
      // Another instance may have applied the same step a moment earlier.
      if ((await version(db)) <= v) throw e
    }
  }
}
