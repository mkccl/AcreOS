import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { accountRequest, openAccounts } from '../src/server/accounts.server.ts'
import { initial, TANK_LITRES } from '../src/game/farm.ts'
import { todayNet } from '../src/game/cashFlow.ts'
import { developerFunds, guest, maxSaveBytes } from '../src/lib/account.ts'
import { slots } from '../src/lib/saves.ts'

const origin = 'https://acreos.example'
const clientId = 'test-client.apps.googleusercontent.com'
const { privateKey, publicKey } = await generateKeyPair('RS256')
const keys = createLocalJWKSet({ keys: [await exportJWK(publicKey)] })
const farm = {
  name: 'Hawthorn',
  createdAt: 12,
  lastPlayedAt: 25,
  progress: { farm: initial(), code: 'farm.wait(2)', speed: 5, follow: true },
}
const slot = slots[0]
let db: ReturnType<typeof openAccounts>
let devEmail: string | undefined
beforeEach(() => {
  devEmail = undefined
  db = openAccounts(':memory:')
})
afterEach(() => {
  if (db.isOpen) db.close()
})

function request(method = 'GET', cookie = '', session = '', data?: unknown, extra = {}) {
  const request = new Request(origin + '/api/account', {
    method,
    headers: {
      origin,
      cookie,
      'X-AcreOS': '1',
      'X-AcreOS-Session': session,
      'Content-Type': 'application/json',
      ...extra,
    },
    body: JSON.stringify(data),
  })
  return accountRequest(request, { clientId, db, keys, devEmail })
}

const readCookie = (response: Response) => response.headers.get('set-cookie')!.split(';')[0]

async function challenge() {
  const response = await request()
  assert.match(response.headers.get('cache-control')!, /no-store/)
  const { player, google } = await response.json()
  assert.equal(player, null)
  assert.equal(google.clientId, clientId)
  return { cookie: readCookie(response), nonce: google.nonce }
}

function credential(nonce: string, claims = {}, key = privateKey) {
  return new SignJWT({
    sub: 'player-1',
    nonce,
    email: 'player@example.org',
    email_verified: true,
    iss: 'https://accounts.google.com',
    aud: clientId,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256' })
    .sign(key)
}

async function login(claims = {}) {
  const { cookie, nonce } = await challenge()
  const token = await credential(nonce, claims)
  const response = await request('POST', cookie, '', { credential: token })
  assert.equal(response.status, 200)
  const newCookie = readCookie(response)
  assert.notEqual(newCookie, cookie)
  for (const flag of ['__Host-acreos=', 'HttpOnly', 'SameSite=Strict', 'Secure', 'Path=/']) {
    assert.ok(response.headers.get('set-cookie')?.includes(flag))
  }
  const { player, saves } = await response.json()
  assert.ok(player.session && player.session !== nonce)
  assert.ok(player.expiresAt > Date.now())
  assert.ok(!JSON.stringify(player).includes(token))
  return {
    player,
    saves,
    cookie: newCookie,
    get: async () => (await request('GET', newCookie)).json(),
    write: (data: unknown) => request('PUT', newCookie, player.session, data),
    edit: (data: unknown) => request('PATCH', newCookie, player.session, data),
    logout: () => request('DELETE', newCookie, player.session),
  }
}

test('without Google configuration the site has a working guest mode and no account writes', async () => {
  const url = origin + '/api/account'
  const response = await accountRequest(new Request(url), {})
  assert.deepEqual(await response.json(), guest)
  assert.equal(response.headers.get('set-cookie'), null)
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await accountRequest(new Request(url, { method }), {})).status, 503)
  }
})

test('developer access requires a configured, verified email and the same live session', async () => {
  const account = await login()
  assert.equal(account.player.developer, false)
  const { revision } = await (await account.write({ slot, farm, revision: null })).json()
  const edit = { slot, revision, action: 'funds', developer: true, email: 'player@example.org' }
  assert.equal((await account.edit(edit)).status, 403)
  devEmail = '  PLAYER@example.org  '
  assert.equal((await account.get()).player.developer, true)
  const other = await login({ sub: 'other', email: 'player+test@example.org' })
  assert.equal(other.player.developer, false)
  assert.equal((await other.edit(edit)).status, 403)
  assert.equal((await request('PATCH', '', '', edit)).status, 401)
  assert.equal((await request('PATCH', account.cookie, other.player.session, edit)).status, 401)
  devEmail = ''
  assert.equal((await account.get()).player.developer, false)
  assert.equal((await account.edit(edit)).status, 403)
  assert.equal((await account.get()).saves[0].revision, revision)
  devEmail = 'player@example.org'
  await account.logout()
  assert.equal((await account.edit(edit)).status, 401)
})

test('developer actions update only the saved field and keep cloud revisions and cash flow consistent', async () => {
  devEmail = 'player@example.org'
  const account = await login()
  assert.equal(account.player.developer, true)
  const state = initial()
  state.fields.push({ ...state.fields[0], id: 1, name: 'South', minutes: 260, fuel: 2 })
  const progress = { ...farm.progress, farm: state, fieldId: 1 }
  const save = await account.write({ slot, farm: { ...farm, progress }, revision: null })
  let { revision } = await save.json()
  const first = revision
  const edit = async (action: string) => {
    const response = await account.edit({ slot, revision, action, fieldId: 0 })
    assert.equal(response.status, 200)
    const result = await response.json()
    assert.notEqual(result.revision, revision)
    revision = result.revision
    const updated = JSON.parse(result.data).progress
    assert.equal(updated.code, progress.code)
    assert.deepEqual(updated.farm.fields[0], state.fields[0])
    return updated.farm
  }
  assert.equal((await account.edit({ slot, revision, action: 'balance' })).status, 400)
  const funded = await edit('funds')
  assert.equal(funded.balance, state.balance + developerFunds)
  assert.equal(todayNet(funded), developerFunds)
  assert.equal((await account.edit({ slot, revision: first, action: 'funds' })).status, 409)
  for (const key of ['turbo', 'sensor', 'greenhouse']) {
    assert.equal((await edit(key)).fields[1][key], true)
    assert.equal((await edit(key)).fields[1][key], false)
  }
  const refreshed = await edit('refresh')
  assert.equal(refreshed.fields[1].fuel, TANK_LITRES)
  assert.equal(refreshed.fields[1].minutes, 0)
  assert.equal(refreshed.day, state.day)
  assert.equal(refreshed.balance, funded.balance)
  assert.deepEqual(JSON.parse((await account.get()).saves[0].data).progress.farm, refreshed)
})

test('a TLS proxy uses the public origin and secure cookies, while plain HTTP only works locally', async () => {
  const headers = { 'X-AcreOS': '1', 'Sec-Fetch-Site': 'same-origin' }
  const internal = 'http://acreos-server:3000/api/account'
  const options = { clientId, db, keys, origin }
  const get = () => new Request(internal, { headers })
  assert.equal((await accountRequest(get(), { clientId, db })).status, 403)
  assert.equal((await accountRequest(new Request(internal), options)).status, 403)
  const crossSite = new Request(internal, {
    headers: { ...headers, 'Sec-Fetch-Site': 'cross-site' },
  })
  assert.equal((await accountRequest(crossSite, options)).status, 403)
  const start = await accountRequest(get(), options)
  const { google } = await start.json()
  const token = await credential(google.nonce)
  const post = (caller: string) =>
    accountRequest(
      new Request(internal, {
        method: 'POST',
        headers: {
          ...headers,
          cookie: readCookie(start),
          origin: caller,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ credential: token }),
      }),
      options,
    )
  assert.equal((await post(new URL(internal).origin)).status, 403)
  const signedIn = await post(origin)
  assert.equal(signedIn.status, 200)
  assert.match(signedIn.headers.get('set-cookie')!, /^__Host-acreos=.*; Secure/)
  const local = new Request('http://localhost:3000/api/account', { headers })
  const dev = await accountRequest(local, { clientId, db })
  assert.match(dev.headers.get('set-cookie')!, /^acreos=/)
  assert.doesNotMatch(dev.headers.get('set-cookie')!, /Secure/)
})

test('login tolerates a small clock difference between Google and the server', async () => {
  const { player } = await login({ iat: Math.floor(Date.now() / 1000) + 5 })
  assert.equal(player.email, 'player@example.org')
})

test('login requires a Google signature, issuer, audience, fresh claims and this browser’s nonce', async () => {
  const { cookie, nonce } = await challenge()
  const otherKey = await generateKeyPair('RS256')
  for (const token of [
    'bad',
    await credential(nonce, {}, otherKey.privateKey),
    await credential('other'),
    ...(await Promise.all(
      [
        { exp: 1 },
        { exp: undefined },
        { iat: undefined },
        { iat: Math.floor(Date.now() / 1000) - 600 },
        { iat: Math.floor(Date.now() / 1000) + 60 },
        { aud: 'wrong-client' },
        { azp: 'wrong-client' },
        { iss: 'other' },
        { sub: '' },
        { email_verified: false },
        { nonce: undefined },
      ].map((claims) => credential(nonce, claims)),
    )),
  ]) {
    assert.equal((await request('POST', cookie, '', { credential: token })).status, 401)
  }
  const body = { credential: await credential(nonce) }
  assert.equal((await request('POST', '', '', body)).status, 401)
  assert.equal(
    (await request('POST', cookie, '', body, { origin: 'https://other.example' })).status,
    403,
  )
  const result = await Promise.all([
    request('POST', cookie, '', body),
    request('POST', cookie, '', body),
  ])
  assert.deepEqual(result.map((r) => r.status).sort(), [200, 401])
})

test('Google subject owns saves across devices and email changes, even with the same email on another account', async () => {
  const first = await login()
  assert.deepEqual(first.saves, [])
  const save = await first.write({ slot, farm, revision: null, subject: 'player-2' })
  assert.equal(save.status, 200)
  const { revision } = await save.json()
  const second = await login({ sub: 'player-2' })
  assert.deepEqual(second.saves, [])
  assert.equal((await second.write({ slot, farm: null, revision })).status, 409)
  assert.equal(
    (await second.write({ slot, farm: { ...farm, name: 'Wheat' }, revision: null })).status,
    200,
  )
  const returning = await login({ email: 'updated@example.org' })
  assert.equal(returning.player.email, 'updated@example.org')
  assert.deepEqual(returning.saves, [{ slot, revision, data: JSON.stringify(farm) }])
  assert.deepEqual((await first.get()).saves, returning.saves)
  assert.equal(JSON.parse((await second.get()).saves[0].data).name, 'Wheat')
})

test('only the active session can change slots and logout and expiry revoke access', async () => {
  const first = await login()
  const other = await login({ sub: 'player-2' })
  const data = { slot, farm, revision: null }
  assert.equal((await request('PUT', '', first.player.session, data)).status, 401)
  assert.equal((await request('PUT', other.cookie, first.player.session, data)).status, 401)
  assert.equal((await request('DELETE', other.cookie, first.player.session)).status, 401)
  assert.equal(
    (await request('PUT', first.cookie, first.player.session, data, { origin: 'null' })).status,
    403,
  )
  const logout = await first.logout()
  assert.match(logout.headers.get('set-cookie')!, /Max-Age=0/)
  assert.equal((await first.get()).player, null)
  assert.equal((await first.write(data)).status, 401)
  assert.equal((await other.write(data)).status, 200)
  db.exec('UPDATE sessions SET expires = 0')
  assert.equal((await other.write(data)).status, 401)
  assert.equal((await other.get()).player, null)
})

test('validated saves reject stale edits, deletion and reuse, including after recreating a slot', async () => {
  const player = await login()
  const save = (next: unknown, revision: string | null = null) =>
    player.write({ slot, farm: next, revision })
  for (const invalid of [
    {},
    { ...farm, name: 'X'.repeat(25) },
    { ...farm, progress: { farm: {} } },
  ]) {
    assert.equal((await save(invalid)).status, 400)
  }
  assert.equal((await player.write({ slot: 'other', farm, revision: null })).status, 400)
  assert.equal((await save({ ...farm, extra: 'X'.repeat(maxSaveBytes) })).status, 400)
  const original = (await (await save(farm)).json()).revision
  assert.ok(original)
  assert.equal((await save(farm)).status, 409)
  const update = await save({ ...farm, name: 'Orchard' }, original)
  const current = (await update.json()).revision
  assert.notEqual(current, original)
  assert.equal((await save(farm, original)).status, 409)
  assert.equal((await save(null, original)).status, 409)
  assert.equal((await save(null, current)).status, 200)
  assert.deepEqual((await player.get()).saves, [])
  assert.equal((await save(farm)).status, 200)
  assert.equal((await save(null, original)).status, 409)
})

test('closing and reopening the database preserves the farm and the still-valid session', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'acreos-accounts-'))
  const path = join(folder, 'data', 'farms.sqlite')
  try {
    db.close()
    db = openAccounts(path)
    const account = await login()
    assert.equal((await account.write({ slot, farm, revision: null })).status, 200)
    db.close()
    db = openAccounts(path)
    const restored = await account.get()
    assert.deepEqual(restored.player, account.player)
    assert.deepEqual(JSON.parse(restored.saves[0].data), farm)
    await account.logout()
    db.close()
    db = openAccounts(path)
    assert.equal((await account.get()).player, null)
    assert.deepEqual(JSON.parse((await login()).saves[0].data), farm)
  } finally {
    if (db.isOpen) db.close()
    rmSync(folder, { recursive: true, force: true })
  }
})

test('an upload finishing after logout cannot save to the revoked session', async () => {
  const player = await login()
  let controller: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c
    },
  })
  const req = new Request(origin + '/api/account', {
    method: 'PUT',
    body,
    duplex: 'half',
    headers: {
      origin,
      cookie: player.cookie,
      'X-AcreOS': '1',
      'X-AcreOS-Session': player.player.session,
      'Content-Type': 'application/json',
    },
  } as RequestInit)
  const pending = accountRequest(req, { clientId, db, keys })
  await player.logout()
  controller!.enqueue(new TextEncoder().encode(JSON.stringify({ slot, farm, revision: null })))
  controller!.close()
  assert.equal((await pending).status, 401)
  assert.deepEqual((await login()).saves, [])
})

test('a checkpoint survives edits and reloads, rejects stale saves and disappears with its slot', async () => {
  devEmail = 'player@example.org'
  const account = await login()
  const original = {
    ...farm,
    progress: {
      ...farm.progress,
      programs: [{ name: 'Daily', fields: [0], code: 'print(3)' }],
      backup: 'print(2)',
      developerLimits: { fuel: true, shift: false },
    },
  }
  const created = await account.write({ slot, farm: original, revision: null })
  const { revision } = await created.json()
  const edit = (revision: string, action: string) => account.edit({ slot, revision, action })
  assert.equal((await edit(revision, 'restore')).status, 400)
  const checkpoint = await (await edit(revision, 'checkpoint')).json()
  assert.notEqual(checkpoint.revision, revision)
  assert.equal((await edit(revision, 'checkpoint')).status, 409)
  const changed = await account.write({ slot, revision: checkpoint.revision, farm })
  const current = await changed.json()
  const other = await login({ sub: 'other' })
  assert.equal(
    (await other.edit({ slot, revision: current.revision, action: 'restore' })).status,
    409,
  )
  const reloaded = await account.get()
  assert.equal(reloaded.saves[0].checkpointDay, 1)
  assert.equal(reloaded.saves[0].data, JSON.stringify(farm))
  const restored = await (await edit(current.revision, 'restore')).json()
  assert.deepEqual(JSON.parse(restored.data), original)
  assert.equal((await edit(current.revision, 'restore')).status, 409)
  await account.write({ slot, revision: restored.revision, farm: null })
  const recreated = await (await account.write({ slot, revision: null, farm })).json()
  assert.equal((await edit(recreated.revision, 'restore')).status, 400)
})
