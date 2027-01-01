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
  if (current.code === code) return current
  const backup = current.loadedScript ? current.backup : current.code
  return { ...current, code, backup, loadedScript: true }
}

// Undoing an edit to a loaded example should also restore its draft status.
// Otherwise the next example replaces the player's backup with the first one.
export function editDraft(current: EditorDrafts, code: string, loadedCode?: string): EditorDrafts {
  if (current.code === code) return current
  return { ...current, code, loadedScript: code === loadedCode }
}
