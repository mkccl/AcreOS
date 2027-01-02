// Deployments override the game origin with VITE_GAME_URL at build time.
// Plain Node imports this file too, and there import.meta.env is undefined.
export const SITE_ORIGIN = new URL(
  import.meta.env?.VITE_GAME_URL || 'https://play.acreos.hivedale.com',
).origin
export const SITE_NAME = 'AcreOS'
export const DEFAULT_PREVIEW_IMAGE = '/og-preview.jpg'
export const DEFAULT_PREVIEW_IMAGE_ALT =
  'AcreOS 3D farm scene showing a blue tractor harvesting wheat beside a Python script editor'
export const MODELS_PREVIEW_IMAGE = '/og-models.jpg'
export const MODELS_PREVIEW_IMAGE_ALT =
  'AcreOS 3D model gallery showing the A84, C65, and H180 tractors alongside farm implements'

export type PageMeta = {
  path: string
  title: string
  description: string
  image?: string
  imageAlt?: string
}

export function canonicalUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return new URL(normalized, SITE_ORIGIN).href
}

export function absoluteAssetUrl(path: string): string {
  return new URL(path, SITE_ORIGIN).href
}

export function pageHead({
  path,
  title,
  description,
  image = DEFAULT_PREVIEW_IMAGE,
  imageAlt = DEFAULT_PREVIEW_IMAGE_ALT,
}: PageMeta) {
  const url = canonicalUrl(path)
  const imageUrl = absoluteAssetUrl(image)
  return {
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: SITE_NAME },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: url },
      { property: 'og:image', content: imageUrl },
      { property: 'og:image:type', content: 'image/jpeg' },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { property: 'og:image:alt', content: imageAlt },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: imageUrl },
      { name: 'twitter:image:alt', content: imageAlt },
    ],
    links: [{ rel: 'canonical', href: url }],
  }
}

export const publicPageMeta = {
  home: {
    path: '/',
    title: 'AcreOS — Drive tractors with Python or TypeScript',
    description:
      'Write Python or TypeScript in the browser to drive 3D tractors, grow 20 crops, run processing plants, and schedule fleets across three farms.',
  },
  learn: {
    path: '/learn',
    title: 'Learn to code · AcreOS',
    description:
      'An adaptive Python and TypeScript course for career changers. Gemini designs each follow-up from your last mistake and a farm simulator tests it before you see it.',
  },
  practice: {
    path: '/practice',
    title: 'Coding practice · AcreOS',
    description:
      'Practice Python and TypeScript on replayable 3D farm exercises covering loops, crop conditions, watering, and timed harvests.',
  },
  challenges: {
    path: '/challenges',
    title: 'Challenges · AcreOS',
    description:
      'Earn bronze, silver and gold medals in AcreOS with Python or TypeScript scripts that save time, fuel and code on fixed farms.',
  },
  debug: {
    path: '/debug',
    title: 'Debug the harvest · AcreOS',
    description:
      'Run a broken harvest script, spot the skipped wheat rows and fix the loop with a guided Gemini example in Python or TypeScript.',
  },
  demo: {
    path: '/demo',
    title: 'Automation demo · AcreOS',
    description:
      'Preview one morning on a mid-game AcreOS farm with six crops, two processing plants and a fleet run by Python and TypeScript plans. No save slot needed.',
  },
  models: {
    path: '/models',
    title: 'Model gallery · AcreOS',
    description:
      'Inspect the 3D tractors, farm implements, crops, and buildings of AcreOS in an interactive WebGL gallery.',
    image: MODELS_PREVIEW_IMAGE,
    imageAlt: MODELS_PREVIEW_IMAGE_ALT,
  },
} as const satisfies Record<string, PageMeta>
