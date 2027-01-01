export const languages = {
  python: { name: 'Python', file: 'farm.py' },
  typescript: { name: 'TypeScript', file: 'farm.ts' },
}
export type Language = keyof typeof languages

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(languages, value)
}
