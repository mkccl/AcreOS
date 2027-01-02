import { pageHead } from '../lib/seo.ts'
import { MAX_FARM_NAME } from '../lib/saves.ts'
import { titleOf, type Achievement, type Earned } from './achievements.ts'
import { parseSeed } from './seeds.ts'

// What a player chose to put on the card. It travels in the link, so nothing is stored.
export type SharedDetails = { farm?: string; seed?: string; day?: number; season?: number }

export const pickedOn = ({ day, season }: Pick<SharedDetails, 'day' | 'season'>) =>
  season ? (day ? `Day ${day}, season ${season}` : 'Season ' + season) : undefined

export const detailsOf = (earned: Earned, farm?: string, withSeed = true): SharedDetails => ({
  ...(farm && { farm }),
  ...(withSeed && earned.seed && { seed: earned.seed }),
  ...(earned.day && { day: earned.day }),
  season: earned.season,
})

export const cardImage = (id: string) => `/achievements/${id}.jpg`
const pagePath = (id: string) => '/achievements/' + id

export function achievementUrl(origin: string, id: string, details: SharedDetails) {
  const url = new URL(pagePath(id), origin)
  for (const [key, value] of Object.entries(details)) {
    if (value === undefined) continue
    let text = String(value)
    // The router reads each value as JSON first. Quote names like 42 or 1E5 to keep them text.
    if (typeof value === 'string')
      try {
        JSON.parse(text)
        text = JSON.stringify(text)
      } catch {}
    url.searchParams.set(key, text)
  }
  return url.href
}

// Anyone can edit a link, so keep only what a real farm could have.
export function readDetails(search: Record<string, unknown>): SharedDetails {
  const count = (n: unknown) =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n < 100_000 ? n : undefined
  const farm =
    typeof search.farm === 'string'
      ? search.farm.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, MAX_FARM_NAME)
      : undefined
  const seed = typeof search.seed === 'string' ? parseSeed(search.seed) : undefined
  const [day, season] = [count(search.day), count(search.season)]
  return {
    ...(farm && { farm }),
    ...(seed && { seed }),
    ...(day && { day }),
    ...(season && { season }),
  }
}

export const shareText = (a: Achievement) => `I found “${titleOf(a)}” in AcreOS. ${a.earned}`

export function shareLinks(a: Achievement, url: string) {
  const x = new URL('https://x.com/intent/post')
  x.searchParams.set('text', shareText(a))
  x.searchParams.set('url', url)
  // Facebook ignores any text and builds its card from the page.
  const facebook = new URL('https://www.facebook.com/sharer/sharer.php')
  facebook.searchParams.set('u', url)
  return { x: x.href, facebook: facebook.href }
}

// The preview never repeats text from the link, so nobody can put words in the game's mouth.
// Only its address keeps the details: Facebook may open og:url instead of the link that was shared.
export function achievementHead(a: Achievement, details: SharedDetails = {}) {
  const head = pageHead({
    path: pagePath(a.id),
    title: titleOf(a) + ' · AcreOS',
    description: a.earned + ' AcreOS is a farming game you play with Python or TypeScript.',
    image: cardImage(a.id),
    imageAlt: `A seed packet named ${titleOf(a)}. ${a.earned}`,
  })
  return {
    ...head,
    meta: head.meta.map((tag) =>
      'property' in tag && tag.property === 'og:url'
        ? { ...tag, content: achievementUrl(tag.content, a.id, details) }
        : tag,
    ),
  }
}
