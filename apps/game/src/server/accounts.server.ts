import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseCookie, serializeCookie } from 'cookie-es'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { developerEdit } from './developer.server.ts'
import { guest, maxCloudBytes, maxSaveBytes, type AccountState, type CloudSave } from '../lib/account.ts'
import { isSlot, MAX_FARM_NAME, parseFarm, type Slot } from '../lib/saves.ts'

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))
const sessionSeconds = 30 * 24 * 60 * 60
const loginSeconds = 30 * 60
const maxAnonymousSessions = 2000

// The subject owns the saves. Only a verified email can qualify for developer tools.
async function verifyGoogle(
  credential: string,
  clientId: string,
  nonce: string,
  keys: JWTVerifyGetKey,
) {
  const { payload } = await jwtVerify(credential, keys, {
    algorithms: ['RS256'],
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: clientId,
    requiredClaims: ['sub', 'iat', 'exp', 'nonce'],
    maxTokenAge: '5m',
    clockTolerance: 30,
  })
  if (
    payload.nonce !== nonce ||
    payload.aud !== clientId ||
    (payload.azp !== undefined && payload.azp !== clientId) ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    typeof payload.email !== 'string' ||
    !payload.email ||
    payload.email_verified !== true
  )
    throw Error('Invalid Google identity')
  return { subject: payload.sub, email: payload.email }
}

export function openAccounts(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path, { timeout: 3000 })
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, nonce TEXT NOT NULL, expires INTEGER NOT NULL,
      subject TEXT, email TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    CREATE INDEX IF NOT EXISTS anonymous_expiry ON sessions(expires) WHERE subject IS NULL;
    CREATE TABLE IF NOT EXISTS gemini_confirmations (
      subject TEXT PRIMARY KEY, confirmed_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS gemini_usage (
      subject TEXT PRIMARY KEY, day TEXT NOT NULL, calls INTEGER NOT NULL, last_call INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS gemini_guests (
      digest TEXT PRIMARY KEY, confirmed_at INTEGER NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS farms (
      subject TEXT NOT NULL, slot TEXT NOT NULL, revision TEXT NOT NULL, data TEXT NOT NULL,
      PRIMARY KEY (subject, slot)
    ) STRICT;
  `)
  // Checkpoints share the slot's lifetime and are excluded from normal save uploads.
  db.exec('BEGIN IMMEDIATE')
  try {
    if (
      !db
        .prepare('PRAGMA table_info(farms)')
        .all()
        .some((column) => column.name === 'checkpoint')
    )
      db.exec('ALTER TABLE farms ADD COLUMN checkpoint TEXT')
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return db
}

let connection: DatabaseSync | undefined
function database() {
  const path = process.env.ACREOS_DB_PATH || join(homedir(), '.local/share/acreos/farms.sqlite')
  return (connection ??= openAccounts(path))
}

const secret = () => randomBytes(32).toString('base64url')
const digest = (token: string) => createHash('sha256').update(token).digest('hex')

export function reply(data: unknown, status = 200, cookie?: string) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' })
  if (cookie) headers.set('Set-Cookie', cookie)
  return Response.json(data, { status, headers })
}

function isDeveloper(email: string, configured?: string) {
  return email.toLowerCase() === configured?.trim().toLowerCase()
}

function snapshot(
  db: DatabaseSync,
  subject: string,
  email: string,
  session: string,
  expiresAt: number,
  devEmail?: string,
): AccountState {
  const saves = db
    .prepare(
      `
    SELECT slot, revision, data, json_extract(checkpoint, '$.progress.farm.day') AS checkpointDay
    FROM farms WHERE subject = ?
  `,
    )
    .all(subject)
    .map(({ checkpointDay, ...save }) => (checkpointDay ? { ...save, checkpointDay } : save))
  const player = { email, session, expiresAt, developer: isDeveloper(email, devEmail) }
  return { player, saves: saves as CloudSave[] }
}

// Limit streamed bodies too. A missing Content-Length must not bypass the limit.
async function readJson(request: Request, limit: number) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') throw Error()
  if (Number(request.headers.get('content-length')) > limit || !request.body) throw Error()
  const reader = request.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      throw Error()
    }
    chunks.push(value)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

const cloudBytes = `SELECT COALESCE(SUM(length(CAST(data AS BLOB))), 0) FROM farms WHERE subject = ?`

type WriteAttempt = { id: string; attempt: number }

function writeAttempt(value: unknown): WriteAttempt | undefined {
  const { id, attempt } = (value ?? {}) as Partial<WriteAttempt>
  if (typeof id === 'string' && /^[\w-]{1,64}$/.test(id) && Number.isSafeInteger(attempt))
    return attempt! > 0 ? { id, attempt: attempt! } : undefined
}

function writeSlot(
  db: DatabaseSync,
  subject: string,
  slot: Slot,
  revision: string | null,
  data: string | null,
  includeData = false,
  retry?: WriteAttempt,
) {
  // Comparing the revision inside the write also protects against a deleted and recreated slot.
  let next = data === null ? null : randomUUID()
  const size = data === null ? 0 : Buffer.byteLength(data)
  if (retry && revision !== null) {
    // A client repeats one id for every attempt from the same revision until one is
    // confirmed. Recording it in the new revision lets a later attempt replace an
    // earlier one whose reply was lost. Any other write assigns an untagged revision.
    const tag = digest(JSON.stringify([subject, slot, revision, retry.id]))
    if (next) next += `.${tag}.${retry.attempt}`
    if (retry.attempt > 1) {
      const current = db
        .prepare('SELECT revision FROM farms WHERE subject = ? AND slot = ?')
        .get(subject, slot)?.revision as string | undefined
      const [, storedTag, storedAttempt] = current?.split('.') ?? []
      if (current && storedTag === tag && Number(storedAttempt) < retry.attempt) revision = current
    }
  }
  let result
  if (data === null) {
    result = db
      .prepare('DELETE FROM farms WHERE subject = ? AND slot = ? AND revision = ?')
      .run(subject, slot, revision)
  } else if (revision === null) {
    result = db
      .prepare(
        `INSERT OR IGNORE INTO farms (subject, slot, revision, data)
         SELECT ?, ?, ?, ? WHERE (${cloudBytes}) + ? <= ?`,
      )
      .run(subject, slot, next, data, subject, size, maxCloudBytes)
  } else {
    // A write that adds nothing always fits, so a full account can still open its farms.
    result = db
      .prepare(
        `UPDATE farms SET data = ?, revision = ? WHERE subject = ? AND slot = ? AND revision = ?
         AND (? <= length(CAST(data AS BLOB))
           OR (${cloudBytes}) - length(CAST(data AS BLOB)) + ? <= ?)`,
      )
      .run(data, next, subject, slot, revision, size, subject, size, maxCloudBytes)
  }
  if (!result.changes) {
    const current = db
      .prepare('SELECT revision FROM farms WHERE subject = ? AND slot = ?')
      .get(subject, slot)
    // The write matched the stored revision, so only the storage budget refused it.
    return reply(null, data !== null && (current?.revision ?? null) === revision ? 413 : 409)
  }
  return reply({ revision: next, ...(includeData && { data }) })
}

export type AccountOptions = {
  clientId?: string
  devEmail?: string
  origin?: string
  db?: DatabaseSync
  keys?: JWTVerifyGetKey
}
type Session = { nonce: string; expires: number } & (
  { subject: null; email: null } | { subject: string; email: string }
)

export async function readSession(request: Request, options: AccountOptions, bodyLimit: number) {
  const { method, headers } = request
  const site = new URL(options.origin || request.url)
  const secure = site.protocol === 'https:'
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(site.hostname)
  if (
    (!secure && !local) ||
    headers.get('X-AcreOS') !== '1' ||
    (headers.has('Sec-Fetch-Site') && headers.get('Sec-Fetch-Site') !== 'same-origin') ||
    ((method !== 'GET' || headers.has('Origin')) && headers.get('Origin') !== site.origin)
  )
    return reply(null, 403)

  const db = options.db ?? database()
  const name = secure ? '__Host-acreos' : 'acreos'
  const cookie = (token: string, maxAge: number) =>
    serializeCookie(name, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure,
      maxAge,
    })
  const sessionCookie = parseCookie(headers.get('cookie') ?? '')[name]
  if (!sessionCookie && method !== 'GET') return reply(null, 401)
  const tokenHash = digest(sessionCookie ?? '')
  // Resolve the session after reading the upload. A concurrent logout can revoke
  // a session while a large save is still arriving.
  const body =
    method === 'POST' || method === 'PUT' || method === 'PATCH'
      ? await readJson(request, bodyLimit).catch(() => null)
      : null
  const session = db
    .prepare('SELECT nonce, subject, email, expires FROM sessions WHERE digest = ? AND expires > ?')
    .get(tokenHash, Date.now()) as Session | undefined

  // Keeps an anonymous session for guest diagnoses. Signing in still rotates it.
  const extend = (seconds: number) => {
    const now = Date.now()
    const expires = now + seconds * 1000
    const { changes } = db
      .prepare(
        'UPDATE sessions SET expires = ? WHERE digest = ? AND subject IS NULL AND expires > ?',
      )
      .run(expires, tokenHash, now)
    if (changes) return { expires, cookie: cookie(sessionCookie ?? '', seconds) }
  }

  return { db, session, tokenHash, body, cookie, extend }
}

export function anonymousSession(
  db: DatabaseSync,
  session: Session | undefined,
  cookie: (token: string, maxAge: number) => string,
) {
  if (session) return { nonce: session.nonce, cookie: undefined }
  const token = secret()
  const nonce = secret()
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now())
  db.prepare('INSERT INTO sessions (digest, nonce, expires) VALUES (?, ?, ?)').run(
    digest(token),
    nonce,
    Date.now() + loginSeconds * 1000,
  )
  return { nonce, cookie: cookie(token, loginSeconds) }
}

export function loginChallenge(
  db: DatabaseSync,
  session: Session | undefined,
  clientId: string,
  cookie: (token: string, maxAge: number) => string,
) {
  if (session) return reply({ player: null, google: { clientId, nonce: session.nonce } })
  const token = secret()
  const nonce = secret()
  db.exec('BEGIN IMMEDIATE')
  try {
    const now = Date.now()
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now)
    // Make room before insertion so even a full set of longer-lived guests
    // cannot cause the challenge we are about to return to evict itself.
    db.prepare(`
      DELETE FROM sessions WHERE rowid IN (
        SELECT rowid FROM sessions WHERE subject IS NULL ORDER BY expires, rowid
        LIMIT MAX(0, (SELECT COUNT(*) FROM sessions WHERE subject IS NULL) + 1 - ?)
      )
    `).run(maxAnonymousSessions)
    db.prepare('INSERT INTO sessions (digest, nonce, expires) VALUES (?, ?, ?)').run(
      digest(token),
      nonce,
      now + loginSeconds * 1000,
    )
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return reply({ player: null, google: { clientId, nonce } }, 200, cookie(token, loginSeconds))
}

export async function accountRequest(
  request: Request,
  options: AccountOptions = {
    clientId: process.env.GOOGLE_CLIENT_ID,
    devEmail: process.env.ACREOS_DEV_EMAIL,
    origin: process.env.ACREOS_ORIGIN,
  },
): Promise<Response> {
  const { method, headers } = request
  const { clientId } = options
  if (!clientId) return method === 'GET' ? reply(guest) : reply(null, 503)

  const context = await readSession(request, options, method === 'PUT' ? maxSaveBytes : 16_384)
  if (context instanceof Response) return context
  const { db, session, tokenHash, body, cookie } = context

  if (method === 'GET') {
    if (session?.subject)
      return reply(
        snapshot(
          db,
          session.subject,
          session.email,
          session.nonce,
          session.expires,
          options.devEmail,
        ),
      )
    return loginChallenge(db, session, clientId, cookie)
  }

  if (method === 'POST') {
    if (!session || session.subject) return reply(null, 401)
    if (typeof body?.credential !== 'string') return reply(null, 400)
    const identity = await verifyGoogle(
      body.credential,
      clientId,
      session.nonce,
      options.keys ?? googleKeys,
    ).catch(() => null)
    if (!identity) return reply(null, 401)

    // Consume this browser's one-time login challenge and rotate both tokens.
    const token = secret()
    const nonce = secret()
    const expires = Date.now() + sessionSeconds * 1000
    const { changes } = db
      .prepare(
        `
      UPDATE sessions SET digest = ?, nonce = ?, expires = ?, subject = ?, email = ?
      WHERE digest = ? AND subject IS NULL AND expires > ?
    `,
      )
      .run(digest(token), nonce, expires, identity.subject, identity.email, tokenHash, Date.now())
    if (!changes) return reply(null, 401)
    return reply(
      snapshot(db, identity.subject, identity.email, nonce, expires, options.devEmail),
      200,
      cookie(token, sessionSeconds),
    )
  }

  // Bind the page to the same login even if another tab changes the browser cookie.
  if (!session?.subject || headers.get('X-AcreOS-Session') !== session.nonce)
    return reply(null, 401)
  if (method === 'DELETE') {
    db.prepare('DELETE FROM sessions WHERE digest = ?').run(tokenHash)
    const { clearPendingRetries } = await import('./geminiUsage.server.ts')
    clearPendingRetries(db, tokenHash)
    return reply(null, 200, cookie('', 0))
  }

  if (method === 'PATCH') {
    if (!isDeveloper(session.email, options.devEmail)) return reply(null, 403)
    if (!isSlot(body?.slot) || typeof body.revision !== 'string') return reply(null, 400)
    if (body.action === 'checkpoint') {
      const revision = randomUUID()
      const saved = db
        .prepare(
          `
        UPDATE farms SET checkpoint = data, revision = ?
        WHERE subject = ? AND slot = ? AND revision = ? AND json_extract(data, '$.progress.farm.day') IS NOT NULL
        RETURNING data
      `,
        )
        .get(revision, session.subject, body.slot, body.revision)
      return saved ? reply({ revision, data: saved.data }) : reply(null, 409)
    }
    const current = db
      .prepare('SELECT data, checkpoint FROM farms WHERE subject = ? AND slot = ? AND revision = ?')
      .get(session.subject, body.slot, body.revision)
    if (!current) return reply(null, 409)
    let data: string
    try {
      if (body.action === 'restore') {
        if (typeof current.checkpoint !== 'string') return reply(null, 400)
        data = JSON.stringify(parseFarm(current.checkpoint))
      } else data = developerEdit(current.data as string, body.action)
    } catch {
      return reply(null, 400)
    }
    return writeSlot(db, session.subject, body.slot, body.revision, data, true)
  }

  if (method === 'PUT') {
    if (
      !body ||
      !isSlot(body.slot) ||
      !(body.revision === null || typeof body.revision === 'string')
    )
      return reply(null, 400)
    let data = null
    if (body.farm !== null) {
      try {
        const farm = parseFarm(JSON.stringify(body.farm))
        if (farm.name.length > MAX_FARM_NAME) return reply(null, 400)
        data = JSON.stringify(farm)
      } catch {
        return reply(null, 400)
      }
    }
    return writeSlot(
      db,
      session.subject,
      body.slot,
      body.revision,
      data,
      false,
      writeAttempt(body.write),
    )
  }

  return reply(null, 405)
}
