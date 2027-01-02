import type { Program } from './farm.ts'
import { editFile } from './programLibrary.ts'

// Discarding a file's edits returns to its saved version. When a coach fix
// replaces unsaved edits, keep them here so the player can get them back.
export type ReplacedEdits = { name: string; saved: string; before: string; after: string }

export function replacedEdits(replaced: ReplacedEdits[], file?: Program) {
  return file && replaced.find((r) => r.name === file.name && r.saved === file.code)
}

export function forgetEdits(replaced: ReplacedEdits[], name: string) {
  return replaced.filter((r) => r.name !== name)
}

// A coach fix belongs in the file it diagnosed, as an unsaved draft.
// Returns undefined when no saved file is open. The scratch draft takes it then.
export function fixFile(
  programs: Program[],
  name: string | undefined,
  code: string,
  replaced: ReplacedEdits[],
) {
  const file = programs.find((p) => p.name === name)
  if (!file) return
  const current = file.draft ?? file.code
  const earlier = replacedEdits(replaced, file)
  // Fixing an untouched fix keeps the edits from before the first one.
  const before = earlier?.after === current ? earlier.before : current
  const rest = forgetEdits(replaced, file.name)
  return {
    programs: editFile(programs, file.name, code),
    replaced:
      before === file.code
        ? rest
        : [...rest, { name: file.name, saved: file.code, before, after: code }],
  }
}
