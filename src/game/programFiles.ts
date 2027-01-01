import { MAX_CODE, MAX_NAME, MAX_PROGRAMS, type Program } from './farm.ts'
import { languages, type Language } from './language.ts'
import { prepare } from './prepare.ts'
import { programLanguage, suggestCopyName, validateProgramName } from './programLibrary.ts'

// A 12,000-character script can take up to 3 bytes per UTF-16 unit in UTF-8, plus BOM and CRLF.
export const MAX_PROGRAM_FILE_BYTES = MAX_CODE * 4

export const programFileTypes: Record<Language, { extension: string; mime: string }> = {
  python: { extension: '.py', mime: 'text/x-python;charset=utf-8' },
  typescript: { extension: '.ts', mime: 'text/typescript;charset=utf-8' },
}

export type ImportedProgramDraft = {
  filename: string
  language: Language
  code: string
}

const RESERVED_WINDOWS_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const WRONG_EXTENSION = 'Choose a .py or .ts script file.'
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
  const lang = programLanguage({ code: '', fields: [], ...program })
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
  if (!detectProgramLanguage(file.name)) throw new Error(WRONG_EXTENSION)
  if (file.size <= 0) throw new Error(EMPTY_FILE)
  // Check before reading so an oversized file never enters memory.
  if (file.size > MAX_PROGRAM_FILE_BYTES) throw new Error(TOO_LARGE)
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
  imported: Pick<ImportedProgramDraft, 'code' | 'language'>,
  rawName: string,
): { programs: Program[]; program: Program; message: string } {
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
  const lang = programLanguage({ fields: [], ...program })
  const filename = programFilename(program)
  const url = URL.createObjectURL(new Blob([program.code], { type: programFileTypes[lang].mime }))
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
