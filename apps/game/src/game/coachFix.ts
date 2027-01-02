import type { Program } from './farm.ts'
import { currentCode } from './planRequest.ts'
import { editFile } from './programLibrary.ts'

// A coach fix saves over the file, so keep the replaced text here for the player.
export type ReplacedEdits = { name: string; before: string; after: string }

export function replacedEdits(replaced: ReplacedEdits[], file?: Program) {
  return file && replaced.find((r) => r.name === file.name)
}

export function forgetEdits(replaced: ReplacedEdits[], name: string) {
  return replaced.filter((r) => r.name !== name)
}

// A coach fix belongs in the file it diagnosed.
// Returns undefined when no saved file is open. The scratch draft takes it then.
export function fixFile(
  programs: Program[],
  name: string | undefined,
  code: string,
  replaced: ReplacedEdits[],
) {
  const file = programs.find((p) => p.name === name)
  if (!file) return
  const current = currentCode(file)
  const earlier = replacedEdits(replaced, file)
  // Fixing an untouched fix keeps the text from before the first one.
  const before = earlier?.after === current ? earlier.before : current
  const rest = forgetEdits(replaced, file.name)
  return {
    programs: editFile(programs, file.name, code),
    replaced: before === code ? rest : [...rest, { name: file.name, before, after: code }],
  }
}
