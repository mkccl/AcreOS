import { MAX_CODE, MAX_NAME, MAX_PROGRAMS, type Farm, type Program } from './farm.ts'
import { languages, type Language } from './language.ts'
import { prepare } from './prepare.ts'
import { programLanguage, suggestCopyName, validateProgramName } from './programLibrary.ts'
import {
  collectBundle,
  DAMAGED_BUNDLE_ERROR,
  importBundle,
  MAX_BUNDLE_BYTES,
  needsBundle,
  readBundle,
  TOO_LARGE_BUNDLE_ERROR,
  type BundleTarget,
  type ScriptBundle,
} from './scriptBundle.ts'

// A 12,000-character script can take up to 3 bytes per UTF-16 unit in UTF-8, plus BOM and CRLF.
export const MAX_PROGRAM_FILE_BYTES = MAX_CODE * 4

export const programFileTypes: Record<Language, { extension: string; mime: string }> = {
  python: { extension: '.py', mime: 'text/x-python;charset=utf-8' },
  typescript: { extension: '.ts', mime: 'text/typescript;charset=utf-8' },
}

// A distinct extension keeps farm backups out of the script importer.
export const BUNDLE_EXTENSION = '.acreos.json'
const BUNDLE_MIME = 'application/json;charset=utf-8'

export type ImportedProgramDraft = {
  filename: string
  language: Language
  code: string
  bundle?: ScriptBundle
}

// With the library at hand, scripts travel together with what they need.
export type ProgramLibrary = { farm: Farm; programs: Program[] }

const RESERVED_WINDOWS_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const WRONG_EXTENSION = 'Choose a .py or .ts script file, or an .acreos.json bundle.'
const EMPTY_FILE = 'This file is empty. Choose a .py or .ts script with code.'
const TOO_LARGE = 'This file is too large. Keep your script under 12,000 characters.'
const NOT_PLAIN_TEXT = 'This file isn’t a plain text script. Choose a .py or .ts file.'
const UNREADABLE_FILE = 'Couldn’t read this file. Check that it is still available and try again.'
export const FULL_LIBRARY_IMPORT_ERROR =
  'Script library is full. Delete an unused script to make room.'

function basename(filename: string): string {
  return filename.split(/[/\\]/).pop() ?? ''
}

export function detectProgramLanguage(filename: string): Language | null {
  const base = basename(filename).trim()
  if (/\.py$/i.test(base)) return 'python'
  if (/\.ts$/i.test(base)) return 'typescript'
  return null
}

export function programFilename(program: Pick<Program, 'name' | 'language'>): string {
  const lang = programLanguage(program)
  const { extension } = programFileTypes[lang]
  let stem = program.name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
  if (!stem) stem = 'routine'
  else if (RESERVED_WINDOWS_NAME.test(stem)) stem += '-routine'
  return stem + extension
}

const isBundleFile = (filename: string) => /\.acreos\.json$/i.test(basename(filename).trim())

const bundleSource = (program: Program) => ({
  code: program.code,
  language: programLanguage(program),
  file: program,
})

export function exportFilename(program: Program, programs: Program[]): string {
  const filename = programFilename(program)
  return needsBundle(programs, bundleSource(program))
    ? filename.replace(/\.(py|ts)$/, BUNDLE_EXTENSION)
    : filename
}

export function serializeBundle(program: Program, library: ProgramLibrary): string | undefined {
  const bundle = collectBundle(library.farm, library.programs, bundleSource(program))
  if (!bundle) return
  const text = JSON.stringify(bundle, null, 2) + '\n'
  if (new TextEncoder().encode(text).length > MAX_BUNDLE_BYTES) throw new Error(TOO_LARGE_BUNDLE_ERROR)
  return text
}

function parseBundleFile(filename: string, rawText: string): ImportedProgramDraft {
  if (rawText.length > MAX_BUNDLE_BYTES) throw new Error(TOO_LARGE_BUNDLE_ERROR)
  let value: unknown
  try {
    value = JSON.parse(rawText.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error(DAMAGED_BUNDLE_ERROR)
  }
  const bundle = readBundle(value)
  const [root] = bundle.scripts
  return { filename: basename(filename).trim(), language: root.language, code: root.code, bundle }
}

function sentenceCaseIfLower(text: string): string {
  if (text !== text.toLowerCase()) return text
  const chars = Array.from(text)
  if (!chars.length) return text
  return chars[0].toUpperCase() + chars.slice(1).join('')
}

function clipName(raw: string): string {
  return raw
    .slice(0, MAX_NAME)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()
}

export function suggestImportName(programs: Program[], filename: string): string {
  const base = basename(filename)
    .trim()
    .replace(/\.(py|ts)$/i, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const candidate = clipName(sentenceCaseIfLower(base)) || 'Imported script'
  if (!programs.some((p) => p.name === candidate)) return candidate
  return suggestCopyName(programs, candidate)
}

export function parseProgramFile(filename: string, rawText: string): ImportedProgramDraft {
  if (isBundleFile(filename)) return parseBundleFile(filename, rawText)
  const language = detectProgramLanguage(filename)
  if (!language) throw new Error(WRONG_EXTENSION)
  if (rawText.includes('\0')) throw new Error(NOT_PLAIN_TEXT)
  const code = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!code.trim()) throw new Error(EMPTY_FILE)
  prepare(code, false, language)
  return {
    filename: basename(filename).trim(),
    language,
    code,
  }
}

export async function readProgramFile(
  file: Pick<File, 'name' | 'size' | 'text'>,
): Promise<ImportedProgramDraft> {
  const bundled = isBundleFile(file.name)
  if (!bundled && !detectProgramLanguage(file.name)) throw new Error(WRONG_EXTENSION)
  if (file.size <= 0) throw new Error(EMPTY_FILE)
  // Check before reading so an oversized file never enters memory.
  if (bundled && file.size > MAX_BUNDLE_BYTES) throw new Error(TOO_LARGE_BUNDLE_ERROR)
  if (!bundled && file.size > MAX_PROGRAM_FILE_BYTES) throw new Error(TOO_LARGE)
  let text: string
  try {
    text = await file.text()
  } catch {
    throw new Error(UNREADABLE_FILE)
  }
  return parseProgramFile(file.name, text)
}

export function importProgram(
  programs: Program[],
  imported: Pick<ImportedProgramDraft, 'code' | 'language' | 'bundle'>,
  rawName: string,
  target?: BundleTarget,
): { programs: Program[]; program: Program; message: string } {
  if (imported.bundle) {
    if (!target) throw new Error('Choose a farm for these scripts.')
    return importBundle(programs, imported.bundle, rawName, target)
  }
  if (programs.length >= MAX_PROGRAMS) throw new Error(FULL_LIBRARY_IMPORT_ERROR)
  const title = validateProgramName(programs, rawName)
  prepare(imported.code, false, imported.language)
  const program: Program = {
    name: title,
    fields: [],
    code: imported.code,
    language: imported.language,
  }
  return {
    programs: [...programs, program],
    program,
    message: `${title} imported (${languages[imported.language].name})`,
  }
}

export function downloadProgram(program: Pick<Program, 'name' | 'code' | 'language'>): string {
  const lang = programLanguage(program)
  return download(programFilename(program), program.code, programFileTypes[lang].mime)
}

export function downloadSavedProgram(program: Program, library: ProgramLibrary): string {
  const bundle = serializeBundle(program, library)
  return bundle === undefined
    ? downloadProgram(program)
    : download(exportFilename(program, library.programs), bundle, BUNDLE_MIME)
}

function download(filename: string, content: string, mime: string): string {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  try {
    document.body?.append(link)
    link.click()
  } finally {
    link.remove?.()
    // Some browsers start reading the file after the click returns.
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  return filename
}
