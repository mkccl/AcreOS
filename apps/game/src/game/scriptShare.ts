import type { Farm, Progress } from '../lib/saves.ts'
import { newGame, MAX_CODE, MAX_NAME, type Farm as FieldFarm, type Program } from './farm.ts'
import { isLanguage, type Language } from './language.ts'
import { prepare } from './prepare.ts'
import { importProgram } from './programFiles.ts'
import { suggestCopyName } from './programLibrary.ts'
import {
  BundleError,
  collectBundle,
  draftSources,
  importBundle,
  MAX_BUNDLE_BYTES,
  readBundle,
  suggestBundleName,
  TOO_LARGE_BUNDLE_ERROR,
  type BundleTarget,
  type ScriptBundle,
} from './scriptBundle.ts'
import { freshScripts, initialScripts } from './starterScripts.ts'

export const SCRIPT_SHARE_PARAM = 'script'
export const SCRIPT_SHARE_VERSION = '1'
export const BUNDLE_SHARE_VERSION = '2'

// Worst-case JSON UTF-8 size for a 12,000-UTF-16-unit script plus envelope metadata.
// Caps decompressed output to prevent decompression bombs on untrusted links.
export const MAX_SHARE_DECOMPRESSED_BYTES = MAX_CODE * 6 + 1024
export const MAX_SHARE_ENCODED_CHARS = Math.ceil((MAX_SHARE_DECOMPRESSED_BYTES * 4) / 3) + 64

export const EMPTY_SHARE_ERROR = 'Write a script before copying a share link.'
export const TOO_LONG_SHARE_ERROR = 'Keep your script under 12,000 characters to share a link.'
export const UNSUPPORTED_SHARE_ERROR =
  'This script contains unsupported characters and cannot be shared.'
export const DAMAGED_SHARE_LINK_ERROR =
  'This script link is damaged or incomplete. Ask the sender to copy the full link again.'
export const TOO_LONG_SHARE_LINK_ERROR =
  'This script link is too long. AcreOS scripts can be up to 12,000 characters.'
export const UNSUPPORTED_COMPRESSION_LINK_ERROR =
  'This browser cannot open compressed script links. Ask the sender for a .py or .ts file instead.'

export type SharedScript = {
  language: Language
  code: string
  name?: string
  // Present when the script has a role or dependencies. The fields above describe its main file.
  bundle?: ScriptBundle
}

type ShareInput = { code: string; language: Language; name?: string; bundle?: ScriptBundle }

export type ParsedScriptShare =
  | { ok: true; script: SharedScript }
  | { ok: false; kind: 'damaged' | 'too-long'; message: string }

type SharePayloadV1 = {
  l: Language
  c: string
  n?: string
}

class PayloadTooLongError extends Error {
  constructor() {
    super(TOO_LONG_SHARE_LINK_ERROR)
  }
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export function normalizeShareCode(raw: string): string {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

export function sanitizeShareName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()
  return cleaned || undefined
}

function toBase64Url(bytes: Uint8Array): string {
  const chunks: string[] = []
  const chunkSize = 0x2000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)))
  }
  return btoa(chunks.join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromBase64Url(encoded: string): Uint8Array {
  if (!encoded || encoded.length % 4 === 1 || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error('Invalid base64url')
  }
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (encoded.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function concatBytes(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

async function runStream(
  input: Uint8Array,
  stream: CompressionStream | DecompressionStream,
  maxBytes?: number,
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  const writePromise = (async () => {
    await writer.write(input as BufferSource)
    await writer.close()
  })()
  // Prevent unhandled rejections if the reader aborts early (e.g. size cap or corrupt stream).
  writePromise.catch(() => {})

  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (maxBytes !== undefined && total > maxBytes) {
        await Promise.allSettled([reader.cancel(), writer.abort()])
        throw new PayloadTooLongError()
      }
      chunks.push(value)
    }
    await writePromise
    return concatBytes(chunks, total)
  } catch (error) {
    await Promise.allSettled([reader.cancel(), writer.abort()])
    throw error
  }
}

// Adds the role and saved dependencies of a farm script. Plain scripts pass through unchanged.
export function shareInput(
  farm: FieldFarm,
  programs: Program[],
  input: { code: string; language: Language; name?: string },
  file?: Program,
): ShareInput {
  const bundle = collectBundle(farm, programs, { ...input, file })
  return bundle ? { ...input, bundle } : input
}

export async function encodeScriptShareToken(
  input: ShareInput,
  options?: { compress?: boolean },
): Promise<string> {
  if (input.bundle) {
    const raw = encoder.encode(JSON.stringify(readBundle(input.bundle)))
    if (raw.byteLength > MAX_BUNDLE_BYTES) throw new Error(TOO_LARGE_BUNDLE_ERROR)
    const token = await packToken(BUNDLE_SHARE_VERSION, raw, options)
    if (token.length > MAX_SHARE_ENCODED_CHARS)
      throw new Error('These scripts are too large for a link. Download them from Saved scripts.')
    return token
  }
  if (!isLanguage(input.language)) {
    throw new Error('Unsupported script language.')
  }
  if (input.code.includes('\0')) {
    throw new Error(UNSUPPORTED_SHARE_ERROR)
  }
  const code = normalizeShareCode(input.code)
  if (!code.trim()) {
    throw new Error(EMPTY_SHARE_ERROR)
  }
  if (code.length > MAX_CODE) {
    throw new Error(TOO_LONG_SHARE_ERROR)
  }
  const name = sanitizeShareName(input.name)
  const payload: SharePayloadV1 = name
    ? { l: input.language, c: code, n: name }
    : { l: input.language, c: code }
  return packToken(SCRIPT_SHARE_VERSION, encoder.encode(JSON.stringify(payload)), options)
}

async function packToken(version: string, raw: Uint8Array, options?: { compress?: boolean }) {
  if (options?.compress !== false && typeof CompressionStream === 'function') {
    try {
      const compressed = await runStream(raw, new CompressionStream('deflate-raw'))
      if (compressed.byteLength < raw.byteLength) {
        return `${version}.z.${toBase64Url(compressed)}`
      }
    } catch {
      // Fall back to raw encoding if stream compression fails.
    }
  }
  return `${version}.r.${toBase64Url(raw)}`
}

export async function buildScriptShareUrl(
  baseUrl: string,
  input: ShareInput,
  options?: { compress?: boolean },
): Promise<string> {
  const token = await encodeScriptShareToken(input, options)
  const cleanBase = baseUrl.split('#', 1)[0]
  return `${cleanBase}#${SCRIPT_SHARE_PARAM}=${token}`
}

export function extractScriptShareToken(hash: string): string | null {
  const body = hash.startsWith('#') ? hash.slice(1) : hash
  if (!body) return null
  const params = new URLSearchParams(body)
  if (!params.has(SCRIPT_SHARE_PARAM)) return null
  return params.get(SCRIPT_SHARE_PARAM) ?? ''
}

export function hasScriptShareHash(hash: string): boolean {
  return extractScriptShareToken(hash) !== null
}

export function clearScriptShareHash(hash: string): string {
  const body = hash.startsWith('#') ? hash.slice(1) : hash
  if (!body) return ''
  const params = new URLSearchParams(body)
  if (!params.has(SCRIPT_SHARE_PARAM)) return hash
  params.delete(SCRIPT_SHARE_PARAM)
  const rest = params.toString()
  return rest ? `#${rest}` : ''
}

export function replaceBrowserHash(nextHash: string) {
  if (typeof window === 'undefined') return
  const nextUrl = window.location.pathname + window.location.search + nextHash
  window.history.replaceState(window.history.state, '', nextUrl)
}

export async function decodeScriptShareToken(token: string): Promise<ParsedScriptShare> {
  if (!token) {
    return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
  }
  if (token.length > MAX_SHARE_ENCODED_CHARS) {
    return { ok: false, kind: 'too-long', message: TOO_LONG_SHARE_LINK_ERROR }
  }
  const parts = token.split('.')
  if (parts.length !== 3) {
    return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
  }
  const [version, mode, encoded] = parts
  const bundled = version === BUNDLE_SHARE_VERSION
  if ((version !== SCRIPT_SHARE_VERSION && !bundled) || (mode !== 'z' && mode !== 'r')) {
    return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
  }
  const maxBytes = bundled ? MAX_BUNDLE_BYTES : MAX_SHARE_DECOMPRESSED_BYTES
  const tooLong: ParsedScriptShare = {
    ok: false,
    kind: 'too-long',
    message: bundled ? 'This script link is too large. ' + TOO_LARGE_BUNDLE_ERROR : TOO_LONG_SHARE_LINK_ERROR,
  }

  let bytes: Uint8Array
  try {
    bytes = fromBase64Url(encoded)
  } catch {
    return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
  }

  let payloadBytes: Uint8Array
  if (mode === 'r') {
    if (bytes.byteLength > maxBytes) return tooLong
    payloadBytes = bytes
  } else {
    if (typeof DecompressionStream !== 'function') {
      return { ok: false, kind: 'damaged', message: UNSUPPORTED_COMPRESSION_LINK_ERROR }
    }
    try {
      payloadBytes = await runStream(
        bytes,
        new DecompressionStream('deflate-raw'),
        maxBytes,
      )
    } catch (error) {
      if (error instanceof PayloadTooLongError) return tooLong
      return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(decoder.decode(payloadBytes))
  } catch {
    return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
  }

  if (bundled) {
    try {
      const bundle = readBundle(parsed)
      const [{ name, language, code }] = bundle.scripts
      return { ok: true, script: { language, code, name, bundle } }
    } catch (error) {
      if (error instanceof BundleError && error.kind === 'too-long') return tooLong
      if (error instanceof BundleError && error.kind === 'syntax')
        return {
          ok: false,
          kind: 'damaged',
          message: 'A script in this link cannot be imported. ' + error.message,
        }
      return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
  }
  const record = parsed as Record<string, unknown>
  if (!isLanguage(record.l) || typeof record.c !== 'string') {
    return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
  }
  if (record.c.includes('\0')) {
    return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
  }
  const code = normalizeShareCode(record.c)
  if (!code.trim()) {
    return { ok: false, kind: 'damaged', message: DAMAGED_SHARE_LINK_ERROR }
  }
  if (code.length > MAX_CODE) {
    return { ok: false, kind: 'too-long', message: TOO_LONG_SHARE_LINK_ERROR }
  }
  const name = sanitizeShareName(record.n)
  return {
    ok: true,
    script: name ? { language: record.l, code, name } : { language: record.l, code },
  }
}

export async function parseScriptShareHash(hash: string): Promise<ParsedScriptShare | null> {
  const token = extractScriptShareToken(hash)
  if (token === null) return null
  return decodeScriptShareToken(token)
}

export function checkSharedScriptSyntax(
  script: Pick<SharedScript, 'code' | 'language'>,
): string | null {
  try {
    prepare(script.code, false, script.language)
    return null
  } catch (error) {
    return (error as Error).message
  }
}

export function suggestSharedScriptName(
  programs: Program[],
  shared: Pick<SharedScript, 'name'>,
): string {
  const candidate = sanitizeShareName(shared.name) ?? 'Shared script'
  if (!programs.some((p) => p.name === candidate)) return candidate
  return suggestCopyName(programs, candidate)
}

export function suggestSharedName(
  programs: Program[],
  shared: Pick<SharedScript, 'name' | 'bundle'>,
  drafts?: string[],
): string {
  return shared.bundle
    ? suggestBundleName(programs, shared.bundle, drafts)
    : suggestSharedScriptName(programs, shared)
}

// An unplayed farm gets its own starter first, so the review matches the result.
export function saveTarget(save: Farm): { progress: Progress; target: BundleTarget } {
  let progress = save.progress
  if (!progress) {
    const farm = newGame(save.seed, save.events)
    const { editor, programs } = freshScripts(farm)
    progress = { farm, fieldId: 0, ...editor, programs, speed: 5, follow: true }
  }
  return {
    progress,
    target: { farm: progress.farm, fieldId: progress.fieldId ?? 0, drafts: draftSources(progress) },
  }
}

export function addSharedScriptToSave(
  save: Farm,
  shared: Pick<SharedScript, 'code' | 'language' | 'bundle'>,
  rawName: string,
): { save: Farm; program: Program; message: string } {
  if (shared.bundle) {
    const { progress, target } = saveTarget(save)
    const imported = importBundle(progress.programs ?? [], shared.bundle, rawName, target)
    return {
      save: { ...save, progress: { ...progress, programs: imported.programs } },
      program: imported.program,
      message: imported.message,
    }
  }
  const imported = importProgram(save.progress?.programs ?? [], shared, rawName)
  let progress: Progress
  if (save.progress) {
    progress = { ...save.progress, programs: imported.programs }
  } else {
    const farm = newGame(save.seed, save.events)
    const { editor, programs } = freshScripts(farm, 'python', imported.programs)
    progress = { farm, fieldId: 0, ...editor, programs, speed: 5, follow: true }
  }
  return {
    save: { ...save, progress },
    program: imported.program,
    message: imported.message,
  }
}

// The demo has a full script library, so every reviewed file comes along.
export function addBundleToDemo(base: Progress, bundle: ScriptBundle): Progress {
  const { programs } = initialScripts(base.farm, base)
  const drafts = draftSources(base)
  const imported = importBundle(programs, bundle, suggestBundleName(programs, bundle, drafts), {
    farm: base.farm,
    fieldId: base.fieldId ?? 0,
    drafts,
  })
  const machineId = imported.program.machines?.[0]
  return {
    ...base,
    programs: imported.programs,
    activeFile: imported.program.name,
    machineId,
  }
}

// In-memory handoff when a player reviews a shared script on the title screen
// and chooses to try it in /demo without modifying any saved farm.
type StagedDemoScript = { id: number; script: SharedScript }
let nextStageId = 0
let stagedDemoScript: StagedDemoScript | null = null

export function stageReviewedDemoScript(script: SharedScript): number {
  const id = ++nextStageId
  stagedDemoScript = { id, script }
  return id
}

export function peekReviewedDemoScript(): StagedDemoScript | null {
  return stagedDemoScript
}

export function clearReviewedDemoScript(id: number) {
  if (stagedDemoScript?.id === id) stagedDemoScript = null
}
