import type { Language } from './language.ts'

export type Draft = { code: string; backup?: string; loadedScript?: boolean }

// Keep the active draft at the top level so older saves open as Python.
export type EditorDrafts = Draft & {
  language?: Language
  otherDrafts?: Partial<Record<Language, Draft>>
}

export function selectDraft(
  current: EditorDrafts,
  language: Language,
  starter: string,
): EditorDrafts {
  const { language: active = 'python', otherDrafts, ...draft } = current
  if (active === language) return current
  const next = otherDrafts?.[language] ?? { code: starter, loadedScript: true }
  const remaining = { ...otherDrafts, [active]: draft }
  delete remaining[language]
  return { ...next, language, otherDrafts: remaining }
}

export function loadDraft(current: EditorDrafts, code: string): EditorDrafts {
  const backup = !current.loadedScript && current.code !== code ? current.code : current.backup
  return { ...current, code, backup, loadedScript: true }
}
