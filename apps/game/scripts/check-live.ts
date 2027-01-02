// Checks the public links and link previews of a deployed game.
// Run from the repository root: pnpm check:live [origin] [--require-gemini] [--landing [url]]
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseSetCookie, splitSetCookieString } from 'cookie-es'

import { achievements } from '../src/game/achievements.ts'
import { achievementUrl } from '../src/game/achievementShare.ts'
import { SITE_ORIGIN, publicPageMeta } from '../src/lib/seo.ts'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>
type Page = { status: number | string; url: string; type: string; body: string; setCookie: string }

export const readme = () => readFileSync(new URL('../../../README.md', import.meta.url), 'utf8')

/** Every absolute http(s) address in a Markdown text, without duplicates. */
export function addresses(markdown: string): URL[] {
  const found = markdown.match(/https?:\/\/[^\s<>()[\]"'`|]+/g) ?? []
  const unique = new Set<string>()
  for (const text of found) {
    const address = text.replace(/[.,;:!?*_]+$/, '')
    if (URL.canParse(address)) unique.add(new URL(address).href)
  }
  return [...unique].map((href) => new URL(href))
}

export const checkedPages = [
  ...Object.values(publicPageMeta).map((page): string => page.path),
  new URL(achievementUrl(SITE_ORIGIN, achievements[0].id, {})).pathname,
]

function previewTags(html: string) {
  const tags = new Map<string, string>()
  for (const [tag] of html.matchAll(/<(?:meta|link)\b[^>]*>/gi)) {
    const attributes = new Map<string, string>()
    for (const [, name, value] of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g))
      attributes.set(name.toLowerCase(), value.replaceAll('&amp;', '&'))
    const key = attributes.get('property') ?? attributes.get('rel')
    const value = attributes.get('content') ?? attributes.get('href')
    if (key && value !== undefined && !tags.has(key)) tags.set(key, value)
  }
  return tags
}

const trimSlash = (path: string) => path.replace(/\/+$/, '') || '/'

const get: Fetch = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(20_000) })

function checkGemini({ body, setCookie }: Page, origin: string): string | undefined {
  let access
  try {
    access = JSON.parse(body)
  } catch {
    return 'invalid JSON'
  }
  if (access === null) return 'live Gemini is disabled or unconfigured'
  if (typeof access.google?.clientId !== 'string' || !access.google.clientId.trim())
    return 'missing Google client ID (google.clientId)'
  if (typeof access.guest?.left !== 'number' || access.guest.left <= 0)
    return 'no guest diagnoses available (guest.left must be a positive number)'
  const secure = new URL(origin).protocol === 'https:'
  const name = secure ? '__Host-acreos' : 'acreos'
  const session = splitSetCookieString(setCookie)
    .map((cookie) => parseSetCookie(cookie))
    .find((cookie) => cookie?.name === name)
  if (!session?.value) return `missing ${name} session cookie in Set-Cookie`
  if (secure && !session.secure)
    return 'missing Secure attribute on the session cookie in Set-Cookie'
}

type LiveOptions = {
  origin?: string
  markdown?: string
  load?: Fetch
  requireGemini?: boolean
  landingOrigin?: string
}

/** Returns one line per problem. An empty list means every check passed. */
export async function checkLive({
  origin = SITE_ORIGIN,
  markdown = readme(),
  load = get,
  requireGemini = false,
  landingOrigin,
}: LiveOptions = {}): Promise<string[]> {
  const problems: string[] = []
  const coachUrl = origin + '/api/coach?scenario=debug'
  const loaded = new Map<string, Promise<Page>>()
  const open = (url: string) => {
    let page = loaded.get(url)
    if (!page) {
      const request =
        requireGemini && url === coachUrl
          ? load(url, {
              headers: { 'X-AcreOS': '1', Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
            })
          : load(url)
      page = request.then(
        async (response) => {
          const type = response.headers.get('content-type') ?? ''
          const setCookie = response.headers.get('set-cookie') ?? ''
          const body = await response.text()
          return { status: response.status, url: response.url || url, type, body, setCookie }
        },
        (error) => ({
          status: String(error?.cause?.message ?? error),
          url,
          type: '',
          body: '',
          setCookie: '',
        }),
      )
      loaded.set(url, page)
    }
    return page
  }
  const expectOk = async (label: string, url: string) => {
    const page = await open(url)
    if (page.status !== 200) problems.push(`${label}: ${url} returned ${page.status}`)
    else if (new URL(page.url).origin !== new URL(url).origin)
      problems.push(`${label}: ${url} redirects to ${page.url}`)
    else return page
  }

  // README links name the production host. Another deployment is checked on the same paths.
  const links = addresses(markdown).filter((link) => link.origin === SITE_ORIGIN)
  if (!links.length) problems.push(`README: no links to ${SITE_ORIGIN}`)
  for (const link of links) await expectOk('README link', origin + link.pathname + link.search)

  for (const path of checkedPages) {
    const page = await expectOk(path, origin + path)
    if (!page) continue
    const tags = previewTags(page.body)
    for (const name of ['canonical', 'og:url', 'og:image']) {
      const label = `${path} ${name}`
      const value = tags.get(name)
      if (!value) {
        problems.push(`${label}: missing`)
        continue
      }
      const target = URL.canParse(value) ? new URL(value) : undefined
      if (target?.origin !== origin) {
        problems.push(`${label}: ${value} is not on ${origin}`)
        continue
      }
      const isImage = name === 'og:image'
      if (!isImage && trimSlash(target.pathname) !== path)
        problems.push(`${label}: ${value} points to another page`)
      const result = await expectOk(label, target.href)
      if (result && isImage && !result.type.startsWith('image/'))
        problems.push(`${label}: ${value} is ${result.type || 'untyped'}, not an image`)
    }
  }
  if (requireGemini) {
    const page = await expectOk('Gemini', coachUrl)
    if (page) {
      const problem = checkGemini(page, origin)
      if (problem) problems.push(`Gemini: ${coachUrl} ${problem}`)
    }
  }
  if (landingOrigin !== undefined) {
    const landing = new URL(landingOrigin).origin
    for (const path of ['/', '/changelog']) await expectOk('Landing', landing + path)
  }
  return problems
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  let origin: string | undefined
  let landingOrigin: string | undefined
  let requireGemini = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--require-gemini') requireGemini = true
    else if (arg === '--landing') {
      const next = args[i + 1]
      landingOrigin = next && !next.startsWith('--') ? args[++i] : 'https://acreos.hivedale.com'
    } else if (!arg.startsWith('--') && !origin) origin = new URL(arg).origin
    else throw new Error(`Unexpected argument: ${arg}`)
  }
  origin ??= SITE_ORIGIN
  const problems = await checkLive({ origin, requireGemini, landingOrigin })
  for (const problem of problems) console.error('FAIL ' + problem)
  if (problems.length) {
    console.error(`${problems.length} problem(s) found on ${origin}`)
    process.exitCode = 1
  } else {
    console.log(`README links and previews of ${checkedPages.join(', ')} work on ${origin}`)
    if (requireGemini) console.log('Gemini guest access is available on /debug')
    if (landingOrigin) console.log(`Landing page and changelog work on ${new URL(landingOrigin).origin}`)
  }
}
