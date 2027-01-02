import { parser as javascript } from '@lezer/javascript'
import { parser as python } from '@lezer/python'
import type { EditorDrafts } from './drafts.ts'
import { MAX_CODE, MAX_NAME, MAX_PROGRAMS, type Farm, type Program } from './farm.ts'
import { scriptKind } from './fleetPrograms.ts'
import { harvesterIds, harvesterNames, isHarvester, type Harvester } from './harvesters.ts'
import { isLanguage, languages, type Language } from './language.ts'
import { MAX_MACHINES, machines, nameKey, tractorId, type Machine } from './machines.ts'
import { prepare } from './prepare.ts'
import { programLanguage, suggestCopyName, validateProgramName } from './programLibrary.ts'
import { isScriptId, newScriptId } from './scriptReferences.ts'

const typescript = javascript.configure({ dialect: 'ts' })
type SyntaxNode = ReturnType<typeof python.parse>['topNode']

export const BUNDLE_FORMAT = 'acreos-scripts'
export const BUNDLE_VERSION = 1
export const MAX_BUNDLE_FILES = 20
export const MAX_BUNDLE_CODE = 48_000
// Room for multi-byte characters, JSON escapes and the description of each file.
export const MAX_BUNDLE_BYTES = MAX_BUNDLE_CODE * 3 + MAX_BUNDLE_FILES * 2048

export const TOO_LARGE_BUNDLE_ERROR = `Share up to ${MAX_BUNDLE_FILES} scripts and ${MAX_BUNDLE_CODE.toLocaleString('en-US')} characters together.`
export const DAMAGED_BUNDLE_ERROR = 'These shared scripts are damaged or incomplete.'
const DEFAULT_NAME = 'Shared script'

type Kind = Machine['kind']
type Role = NonNullable<Program['role']>

export type BundledScript = {
  name: string
  language: Language
  code: string
  role?: Role
  // Only machine scripts carry an ID, a kind and the machines they were linked to.
  id?: string
  kind?: Kind
  machines?: string[]
  helper?: true
}

// The first script is the one that was shared. The rest are what it needs.
export type ScriptBundle = { format: typeof BUNDLE_FORMAT; version: 1; scripts: BundledScript[] }

export class BundleError extends Error {
  kind: 'damaged' | 'too-long' | 'syntax'
  constructor(message: string, kind: BundleError['kind'] = 'damaged') {
    super(message)
    this.kind = kind
  }
}

const normalize = (code: string) => code.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')

// ---- Reading references ----------------------------------------------------

type Literal = { value: string; from: number; to: number }
type Selector = { kind: Kind; ref: string; literal?: Literal }
type References = {
  uses: Literal[]
  calls: (Literal & { selector?: Selector })[]
  ids: Literal[]
  selectors: Selector[]
}

const escapes: Record<string, string> = { n: '\n', t: '\t', r: '\r' }

function readLiteral(code: string, node: SyntaxNode | null | undefined): Literal | undefined {
  if (!node) return
  const text = code.slice(node.from, node.to)
  if (node.name === 'TemplateString' || node.name === 'FormatString') {
    if (/[{}$]/.test(text)) return
  } else if (node.name !== 'String') return
  const match = /^([rRuUfF]?)("""|'''|"|'|`)([\s\S]*)\2$/.exec(text)
  if (!match) return
  const [, prefix, , body] = match
  let value = body
  if (prefix.toLowerCase() !== 'r') {
    let known = true
    value = body.replace(
      /\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|u\{[0-9a-fA-F]{1,6}\}|[\s\S])/g,
      (_, e: string) => {
        if (e.length > 1) {
          const point = parseInt(e.slice(1).replace(/[{}]/g, ''), 16)
          if (point <= 0x10ffff) return String.fromCodePoint(point)
          known = false
          return ''
        }
        if (/[0-9xuUN]/.test(e)) known = false
        return escapes[e] ?? e
      },
    )
    if (!known) return
  }
  return { value, from: node.from, to: node.to }
}

function children(node: SyntaxNode) {
  const list: SyntaxNode[] = []
  for (let child = node.firstChild; child; child = child.nextSibling)
    if (!child.name.endsWith('Comment')) list.push(child)
  return list
}

function methodCall(code: string, node: SyntaxNode | null | undefined) {
  if (node?.name !== 'CallExpression') return
  const [member, args] = children(node)
  if (member?.name !== 'MemberExpression' || args?.name !== 'ArgList') return
  const receiver = member.firstChild
  const method = member.lastChild
  if (!receiver || method?.name !== 'PropertyName') return
  return {
    receiver,
    method: code.slice(method.from, method.to),
    args: children(args).filter((arg) => !['(', ')', ','].includes(arg.name)),
  }
}

function readSelector(code: string, node: SyntaxNode | null | undefined): Selector | undefined {
  const call = methodCall(code, node)
  if (!call || code.slice(call.receiver.from, call.receiver.to) !== 'machines') return
  const kind = call.method
  if (kind !== 'tractor' && kind !== 'harvester') return
  if (!call.args.length) return kind === 'tractor' ? { kind, ref: '' } : undefined
  const literal = call.args.length === 1 ? readLiteral(code, call.args[0]) : undefined
  if (!literal) return
  return { kind, ref: literal.value, literal }
}

const scanned = new Map<string, References>()

function scan(code: string, language: Language): References {
  const key = language + code
  const cached = scanned.get(key)
  if (cached) return cached
  const found: References = { uses: [], calls: [], ids: [], selectors: [] }
  const aliases = new Map<string, Selector | null>()
  const pending: { literal: Literal; receiver: SyntaxNode }[] = []
  const direct = new Set<number>()
  const text = (node: SyntaxNode) => code.slice(node.from, node.to)
  const tree = (language === 'typescript' ? typescript : python).parse(code)
  tree.iterate({
    enter({ name, node, from, to }) {
      if (name === 'ExpressionStatement' && node.parent?.name === 'Script') {
        // The same form prepare() accepts.
        const word = code.slice(from, to)
        const match = /^use\s*\(\s*("(?:[^"\\]|\\.)*")\s*\);?$/.exec(word)
        if (match && !word.includes('\n')) {
          try {
            const start = from + word.indexOf('"')
            found.uses.push({
              value: JSON.parse(match[1]),
              from: start,
              to: start + match[1].length,
            })
            return false
          } catch {
            // prepare() reports invalid names.
          }
        }
      }
      if (
        name === 'AssignStatement' ||
        name === 'AssignmentExpression' ||
        name === 'VariableDeclaration'
      ) {
        const parts = children(node)
        parts.forEach((part, i) => {
          if (part.name !== 'AssignOp' && part.name !== 'Equals') return
          const target = parts
            .slice(0, i)
            .reverse()
            .find((p) => p.name === 'VariableName' || p.name === 'VariableDefinition')
          if (!target) return
          const alias = text(target)
          const selector = readSelector(code, parts[i + 1])
          aliases.set(alias, aliases.has(alias) || !selector ? null : selector)
        })
      }
      if (name === 'CallExpression') {
        const selector = readSelector(code, node)
        if (selector) found.selectors.push(selector)
        const call = methodCall(code, node)
        if (call?.method === 'run') {
          let arg: SyntaxNode | undefined = call.args[0]
          if (arg?.name === 'VariableName' && call.args[1]?.name === 'AssignOp')
            arg = text(arg) === 'script' ? call.args[2] : undefined
          const literal = readLiteral(code, arg)
          if (literal) {
            pending.push({ literal, receiver: call.receiver })
            direct.add(literal.from)
          }
        }
      }
      if (name === 'String' || name === 'TemplateString' || name === 'FormatString') {
        if (to - from > 60 || direct.has(from)) return
        const literal = readLiteral(code, node)
        if (literal && isScriptId(literal.value)) found.ids.push(literal)
      }
    },
  })
  for (const { literal, receiver } of pending) {
    const selector =
      readSelector(code, receiver) ??
      (receiver.name === 'VariableName' ? (aliases.get(text(receiver)) ?? undefined) : undefined)
    found.calls.push({ ...literal, selector })
  }
  if (scanned.size > 200) scanned.clear()
  scanned.set(key, found)
  return found
}

function rewrite(code: string, edits: { from: number; to: number; value: string }[]) {
  let out = ''
  let at = 0
  for (const edit of [...edits].sort((a, b) => a.from - b.from)) {
    if (edit.from < at) continue
    out += code.slice(at, edit.from) + JSON.stringify(edit.value)
    at = edit.to
  }
  return out + code.slice(at)
}

// ---- Dependency graph ------------------------------------------------------

type Entry = {
  name: string
  language: Language
  code: string
  role?: Role
  id?: string
  helper?: boolean
}

const callsJobs = (role?: Role) => !role || role === 'field'

// Follows use() everywhere and job calls only where a caller may run machines.
// A helper runs in its caller's scope, so it inherits that right.
function walk<T extends Entry>(root: T, library: T[]) {
  const order: T[] = [root]
  const callers = new Set<T>()
  const visited = new Set<T>()
  const byName = new Map(library.map((e) => [e.name, e]))
  const jobs = new Map<string, T>()
  for (const e of library)
    if (e.role === 'machine') {
      jobs.set(e.name, e)
      if (e.id) jobs.set(e.id, e)
    }
  const helperFor = (from: T, name: string) => {
    const helper = byName.get(name)
    return helper?.helper && !helper.role && helper.language === from.language ? helper : undefined
  }
  function visit(entry: T, canCall: boolean, path: T[]) {
    if (canCall ? callers.has(entry) : visited.has(entry) || callers.has(entry)) return
    ;(canCall ? callers : visited).add(entry)
    if (!order.includes(entry)) order.push(entry)
    const refs = scan(entry.code, entry.language)
    for (const use of refs.uses) {
      const helper = helperFor(entry, use.value)
      if (!helper) continue
      if (helper === root || path.includes(helper))
        throw new BundleError(
          'Circular helper reference: ' + [...path, helper].map((e) => e.name).join(' → '),
          'syntax',
        )
      visit(helper, canCall, [...path, helper])
    }
    if (!canCall) return
    for (const ref of [...refs.calls, ...refs.ids]) {
      const job = jobs.get(ref.value)
      if (job) visit(job, false, [job])
    }
  }
  visit(root, callsJobs(root.role), [root])
  return { order, callers, jobs, helperFor }
}

// ---- Building --------------------------------------------------------------

const unsafeName = /[\u0000-\u001F\u007F-\u009F\u200E\u200F\u2028-\u202E\u2066-\u2069]/

function cleanName(raw: string) {
  return (
    raw
      .replace(new RegExp(unsafeName, 'g'), '')
      .trim()
      .slice(0, MAX_NAME)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd() || DEFAULT_NAME
  )
}

const validName = (name: unknown): name is string =>
  typeof name === 'string' &&
  !!name &&
  name.length <= MAX_NAME &&
  name === name.trim() &&
  !unsafeName.test(name) &&
  !isScriptId(name)

const placeholders = (names: Iterable<string>) =>
  [...names].map((name): Program => ({ name, code: '', fields: [] }))

function freeName(taken: Set<string>, name: string) {
  return taken.has(name) || isScriptId(name) ? suggestCopyName(placeholders(taken), name) : name
}

function inferKind(sources: string[]): Kind | undefined {
  const kind = scriptKind({ name: '', fields: [], code: sources.join('\n') }, new Map())
  return kind === 'any' ? undefined : kind
}

function checkSyntax(entry: Entry, scheduled: boolean) {
  try {
    prepare(entry.code, scheduled, entry.language)
  } catch (error) {
    throw new BundleError(entry.name + ' · ' + (error as Error).message, 'syntax')
  }
}

// Helpers loaded by a machine script or plan follow the same daily rules.
function checkBundleSyntax<T extends Entry>(graph: ReturnType<typeof walk<T>>) {
  const daily = new Set<T>()
  const mark = (entry: T) => {
    if (daily.has(entry)) return
    daily.add(entry)
    for (const use of scan(entry.code, entry.language).uses) {
      const helper = graph.helperFor(entry, use.value)
      if (helper) mark(helper)
    }
  }
  for (const entry of graph.order) if (entry.role) mark(entry)
  for (const entry of graph.order) checkSyntax(entry, daily.has(entry))
}

function checkSize(scripts: { code: string }[]) {
  const total = scripts.reduce((sum, s) => sum + s.code.length, 0)
  if (scripts.length > MAX_BUNDLE_FILES || total > MAX_BUNDLE_CODE)
    throw new BundleError(TOO_LARGE_BUNDLE_ERROR, 'too-long')
}

export type BundleSource = {
  code: string
  language: Language
  name?: string
  // The saved file being shared, when there is one.
  file?: Program
}

type Source = Entry & { file?: Program }

function sourceGraph(programs: Program[], source: BundleSource) {
  const entry = (file: Program): Source => ({
    name: file.name,
    language: programLanguage(file),
    code: normalize(file.code),
    role: file.role,
    id: file.scriptId,
    helper: file.helper,
    file,
  })
  const root: Source = {
    name: source.file?.name ?? source.name ?? DEFAULT_NAME,
    language: source.language,
    code: normalize(source.code),
    role: source.file?.role,
    id: source.file?.scriptId,
    helper: source.file?.helper,
    file: source.file,
  }
  // The shared draft stands in for its saved version, so a cycle back to it is caught.
  const library = programs.flatMap((p) =>
    p.name === source.file?.name ? [root] : p.code.trim() ? [entry(p)] : [],
  )
  return { root, graph: walk(root, library) }
}

export function needsBundle(programs: Program[], source: BundleSource) {
  if (!source.code.trim()) return false
  if (source.file?.role) return true
  if (!/\b(use|run)\b|#/.test(source.code)) return false
  try {
    return sourceGraph(programs, source).graph.order.length > 1
  } catch {
    return true
  }
}

// Returns undefined for a plain script, which keeps the single-file formats.
export function collectBundle(
  farm: Farm,
  programs: Program[],
  source: BundleSource,
): ScriptBundle | undefined {
  if (!needsBundle(programs, source)) return
  const { root, graph } = sourceGraph(programs, source)
  checkSize(graph.order)
  checkBundleSyntax(graph)
  if (graph.order.some((e) => e.code.includes('\0')))
    throw new BundleError('This script contains unsupported characters and cannot be shared.')

  const taken = new Set(graph.order.map((e) => e.name).filter(validName))
  const names = new Map<Source, string>()
  const ids = new Map<Source, string>()
  const issued = [...programs]
  for (const e of graph.order) {
    // An unnamed draft gives way to a dependency that already has its default name.
    const clash = e === root && graph.order.some((d) => d !== root && d.name === e.name)
    const name =
      validName(e.name) && !clash
        ? e.name
        : freeName(taken, validName(e.name) ? e.name : cleanName(e.name))
    taken.add(name)
    names.set(e, name)
    if (e.role === 'machine') {
      const id = e.id && isScriptId(e.id) ? e.id : newScriptId(issued)
      issued.push({ name: '', code: '', fields: [], scriptId: id })
      ids.set(e, id)
    }
  }

  const roster = new Map(machines(farm).map((m) => [m.id, m]))
  const calledAs = new Map<Source, Kind>()
  for (const caller of graph.callers)
    for (const call of scan(caller.code, caller.language).calls) {
      const job = graph.jobs.get(call.value)
      if (job && call.selector && !calledAs.has(job)) calledAs.set(job, call.selector.kind)
    }

  const scripts = graph.order.map((e): BundledScript => {
    const refs = scan(e.code, e.language)
    const edits: Literal[] = []
    for (const use of refs.uses) {
      const helper = graph.helperFor(e, use.value)
      const name = helper && names.get(helper)
      if (name && name !== use.value) edits.push({ ...use, value: name })
    }
    if (graph.callers.has(e))
      for (const call of refs.calls) {
        const job = graph.jobs.get(call.value)
        if (job && !validName(job.name) && call.value === job.name)
          edits.push({ ...call, value: ids.get(job)! })
      }
    const script: BundledScript = {
      name: names.get(e)!,
      language: e.language,
      code: rewrite(e.code, edits),
    }
    if (e.role) script.role = e.role
    if (e.role === 'machine') {
      script.id = ids.get(e)
      const linked = (e.file?.machines ?? []).filter((id) => roster.has(id))
      const kind =
        roster.get(linked[0])?.kind ??
        calledAs.get(e) ??
        inferKind(walk({ ...e, role: 'machine' }, graph.order).order.map((h) => h.code))
      if (kind) script.kind = kind
      if (linked.length) script.machines = linked
    } else if (e !== root) script.helper = true
    return script
  })
  return readBundle({ format: BUNDLE_FORMAT, version: BUNDLE_VERSION, scripts })
}

// ---- Validation ------------------------------------------------------------

function record(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BundleError(DAMAGED_BUNDLE_ERROR)
  // Schedules, drafts and other saved state never travel in a bundle.
  if (Object.keys(value).some((key) => !keys.includes(key)))
    throw new BundleError(DAMAGED_BUNDLE_ERROR)
  return value as Record<string, unknown>
}

function modelOf(id: string): Harvester | undefined {
  const model = /^harvester-([a-z]+)(?:-\d{1,2})?$/.exec(id)?.[1]
  return model && isHarvester(model) ? model : undefined
}

function kindOfId(id: unknown): Kind | undefined {
  if (typeof id !== 'string') return
  if (/^tractor-[1-9]\d?$/.test(id)) return 'tractor'
  if (modelOf(id)) return 'harvester'
}

function readScript(value: unknown, index: number): BundledScript {
  const fail = () => new BundleError(DAMAGED_BUNDLE_ERROR)
  const raw = record(value, [
    'name',
    'language',
    'code',
    'role',
    'id',
    'kind',
    'machines',
    'helper',
  ])
  const { name, language, role, id, kind, helper } = raw
  if (!validName(name) || !isLanguage(language) || typeof raw.code !== 'string') throw fail()
  if (raw.code.includes('\0')) throw fail()
  const code = normalize(raw.code)
  if (!code.trim()) throw fail()
  if (code.length > MAX_CODE)
    throw new BundleError('Keep each script under 12,000 characters.', 'too-long')
  const script: BundledScript = { name, language, code }
  if (role !== undefined) {
    if (role !== 'machine' && role !== 'field' && role !== 'farm') throw fail()
    if (index > 0 && role !== 'machine') throw fail()
    script.role = role
  }
  if (role === 'machine') {
    if (!isScriptId(id) || helper !== undefined) throw fail()
    script.id = id as string
    if (kind !== undefined) {
      if (kind !== 'tractor' && kind !== 'harvester') throw fail()
      script.kind = kind
    }
    if (raw.machines !== undefined) {
      const linked = raw.machines
      if (
        !kind ||
        !Array.isArray(linked) ||
        !linked.length ||
        linked.length > MAX_MACHINES ||
        new Set(linked).size !== linked.length ||
        linked.some((m) => kindOfId(m) !== kind)
      )
        throw fail()
      script.machines = [...linked]
    }
    return script
  }
  if (id !== undefined || kind !== undefined || raw.machines !== undefined) throw fail()
  if (index === 0 ? helper !== undefined : !role && helper !== true) throw fail()
  if (index > 0) script.helper = true
  return script
}

export function readBundle(value: unknown): ScriptBundle {
  const raw = record(value, ['format', 'version', 'scripts'])
  if (raw.format !== BUNDLE_FORMAT || raw.version !== BUNDLE_VERSION)
    throw new BundleError(DAMAGED_BUNDLE_ERROR)
  if (!Array.isArray(raw.scripts) || !raw.scripts.length)
    throw new BundleError(DAMAGED_BUNDLE_ERROR)
  if (raw.scripts.length > MAX_BUNDLE_FILES)
    throw new BundleError(TOO_LARGE_BUNDLE_ERROR, 'too-long')
  const scripts = raw.scripts.map(readScript)
  checkSize(scripts)
  const [root] = scripts
  if (!root.role && scripts.length === 1) throw new BundleError(DAMAGED_BUNDLE_ERROR)
  const names = new Set(scripts.map((s) => s.name))
  const ids = scripts.flatMap((s) => (s.id ? [s.id] : []))
  if (names.size !== scripts.length || new Set(ids).size !== ids.length)
    throw new BundleError(DAMAGED_BUNDLE_ERROR)
  for (const script of scripts) checkSyntax(script, !!script.role)
  const graph = walk(root, scripts)
  // Every extra file must be something the shared script actually uses.
  if (graph.order.length !== scripts.length)
    throw new BundleError('These shared scripts include files the main script does not use.')
  checkBundleSyntax(graph)
  return { format: BUNDLE_FORMAT, version: BUNDLE_VERSION, scripts }
}

// ---- Importing -------------------------------------------------------------

export type BundleTarget = {
  farm: Farm
  fieldId?: number
  // Unsaved editor text that may mention a helper or job by name.
  drafts?: string[]
}

export function draftSources(drafts: EditorDrafts | undefined): string[] {
  if (!drafts) return []
  return [drafts, ...Object.values(drafts.otherDrafts ?? {})].flatMap((d) =>
    [d?.code, d?.backup].filter((code): code is string => !!code),
  )
}

// Names and IDs the receiving farm's own code already refers to. An imported
// helper or job never takes one, so existing code cannot start running it.
function claimedNames(programs: Program[], drafts: string[] = []) {
  const claimed = new Set<string>()
  const sources: [string, Language[]][] = [
    ...programs.flatMap((p) =>
      [p.code, p.draft].flatMap((code): [string, Language[]][] =>
        code ? [[code, [programLanguage(p)]]] : [],
      ),
    ),
    ...drafts.map((code): [string, Language[]] => [code, ['python', 'typescript']]),
  ]
  for (const [raw, langs] of sources) {
    const code = normalize(raw)
    for (const id of code.match(/#[A-HJ-NP-Z2-9]{6}/g) ?? []) claimed.add(id)
    if (!/\b(use|run)\b/.test(code)) continue
    for (const [, quoted] of code.matchAll(/\buse\s*\(\s*("(?:[^"\\\n]|\\.)*")/g)) {
      try {
        claimed.add(JSON.parse(quoted))
      } catch {
        // Not a helper call.
      }
    }
    for (const lang of langs) {
      const refs = scan(code, lang)
      for (const ref of [...refs.calls, ...refs.ids]) claimed.add(ref.value)
    }
  }
  return claimed
}

// References the bundle leaves unresolved must not land on an imported file by accident.
function unresolvedNames(graph: ReturnType<typeof walk<BundledScript>>) {
  const names = new Set<string>()
  for (const entry of graph.order) {
    const refs = scan(entry.code, entry.language)
    for (const use of refs.uses) if (!graph.helperFor(entry, use.value)) names.add(use.value)
    if (graph.callers.has(entry))
      for (const ref of [...refs.calls, ...refs.ids])
        if (!graph.jobs.has(ref.value)) names.add(ref.value)
  }
  return names
}

function reservedNames(programs: Program[], bundle: ScriptBundle, drafts?: string[]) {
  const graph = walk(bundle.scripts[0], bundle.scripts)
  return new Set([...claimedNames(programs, drafts), ...unresolvedNames(graph)])
}

export function suggestBundleName(programs: Program[], bundle: ScriptBundle, drafts?: string[]) {
  const [root] = bundle.scripts
  const taken = new Set(programs.map((p) => p.name))
  if (root.role === 'machine')
    for (const name of reservedNames(programs, bundle, drafts)) taken.add(name)
  return freeName(taken, root.name)
}

export function bundleRoomError(programs: Program[], bundle: ScriptBundle) {
  const missing = programs.length + bundle.scripts.length - MAX_PROGRAMS
  if (missing <= 0) return ''
  const count = bundle.scripts.length
  return `Not enough room for ${count} ${count === 1 ? 'script' : 'scripts'}. Delete ${missing} unused ${missing === 1 ? 'script' : 'scripts'} first.`
}

export type PlannedScript = {
  source: BundledScript
  name: string
  kind?: Kind
  machines: Machine[]
}

export type BundlePlan = {
  scripts: PlannedScript[]
  notes: string[]
  warnings: string[]
  moves: Map<string, string>
}

const selectorKey = (kind: Kind, ref: string) => kind + ':' + nameKey(ref)

function resolveMachine(roster: Machine[], kind: Kind, ref: string) {
  const wanted = nameKey(ref)
  const model =
    kind === 'harvester' &&
    harvesterIds.find((k) => k === wanted || nameKey(harvesterNames[k]) === wanted)
  const machine =
    roster.find((m) => m.id === wanted || m.name === ref) ??
    roster.find((m) => nameKey(m.name) === wanted) ??
    roster.find((m) => model && m.id === 'harvester-' + model)
  return machine?.kind === kind ? machine : undefined
}

function refModel(ref: string) {
  const wanted = nameKey(ref)
  return (
    modelOf(wanted) ??
    harvesterIds.find((k) => k === wanted || nameKey(harvesterNames[k]) === wanted)
  )
}

export function planBundle(
  programs: Program[],
  bundle: ScriptBundle,
  target: BundleTarget,
  rootName?: string,
): BundlePlan {
  const { scripts } = bundle
  const [root] = scripts
  const graph = walk(root, scripts)
  const blocked = reservedNames(programs, bundle, target.drafts)
  for (const p of programs) blocked.add(p.name)

  const title = rootName?.trim() || suggestBundleName(programs, bundle, target.drafts)
  blocked.add(title)
  const names = new Map<BundledScript, string>([[root, title]])
  // Keep every free name before handing out copies.
  for (const s of scripts.slice(1))
    if (!blocked.has(s.name)) {
      names.set(s, s.name)
      blocked.add(s.name)
    }
  for (const s of scripts.slice(1))
    if (!names.has(s)) {
      const name = suggestCopyName(placeholders(blocked), s.name)
      names.set(s, name)
      blocked.add(name)
    }

  const { farm } = target
  const field = farm.fields[target.fieldId ?? 0] ?? farm.fields[0]
  const roster = machines(farm)
  const primary = roster.find((m) => m.id === tractorId(field))
  const candidates = (kind: Kind) =>
    roster.filter((m) => m.kind === kind && (m.kind === 'harvester' || m.fieldId === field.id))

  const called = new Map<BundledScript, Selector[]>()
  const open = new Set<BundledScript>()
  for (const caller of graph.callers) {
    const refs = scan(caller.code, caller.language)
    for (const call of refs.calls) {
      const job = graph.jobs.get(call.value)
      if (!job) continue
      if (call.selector) called.set(job, [...(called.get(job) ?? []), call.selector])
      else open.add(job)
    }
    for (const ref of refs.ids) {
      const job = graph.jobs.get(ref.value)
      if (job) open.add(job)
    }
  }

  // One mapping for the whole bundle keeps jobs that shared a machine together.
  const chosen = new Map<string, Machine | undefined>()
  const moves = new Map<string, string>()
  const used = new Set<string>()
  function choose(kind: Kind, ref: string, hints: string[] = []) {
    if (!nameKey(ref)) {
      if (kind !== 'tractor' || !primary) return
      used.add(primary.id)
      return primary
    }
    const key = selectorKey(kind, ref)
    if (chosen.has(key)) return chosen.get(key)
    const options = candidates(kind)
    const exact = resolveMachine(roster, kind, ref)
    let machine = exact && options.includes(exact) ? exact : undefined
    if (!machine) {
      // A custom name says nothing here, so fall back on where the job was linked.
      const custom = !kindOfId(nameKey(ref)) && !refModel(ref)
      const known = custom ? hints : [ref]
      const same = options.filter((m) => custom && hints.includes(m.id))
      const models = kind === 'harvester' ? known.map(refModel) : []
      const alike = options.filter((m) => m.kind === 'harvester' && models.includes(m.model))
      const pool = same.length ? same : alike.length ? alike : options
      machine = pool.find((m) => !used.has(m.id)) ?? pool[0]
      if (machine) moves.set(key, machine.id)
    }
    if (machine) used.add(machine.id)
    chosen.set(key, machine)
    return machine
  }

  const kinds = new Map<BundledScript, Kind | undefined>()
  const refsOf = new Map<BundledScript, string[]>()
  for (const s of scripts) {
    if (s.role !== 'machine') continue
    const selectors = called.get(s) ?? []
    const kind =
      s.kind ?? selectors[0]?.kind ?? inferKind(walk(s, scripts).order.map((h) => h.code))
    kinds.set(s, kind)
    const named = selectors.filter((c) => c.kind === kind).map((c) => c.ref)
    refsOf.set(s, named.length && !open.has(s) ? named : [...named, ...(s.machines ?? [])])
  }
  // Settle exact matches first so a moved job prefers a machine nobody else took.
  for (const [s, refs] of refsOf) {
    const kind = kinds.get(s)
    if (!kind) continue
    for (const ref of refs) {
      const exact = nameKey(ref) ? resolveMachine(roster, kind, ref) : primary
      if (exact && candidates(kind).includes(exact)) choose(kind, ref)
    }
  }

  const planned = scripts.map((source): PlannedScript => {
    const plan: PlannedScript = { source, name: names.get(source)!, machines: [] }
    if (source.role !== 'machine') return plan
    const kind = kinds.get(source)
    plan.kind = kind
    if (!kind) return plan
    const refs = refsOf.get(source)!
    const linked = refs.length
      ? refs.map((ref) => choose(kind, ref, source.machines))
      : [kind === 'tractor' ? primary : candidates(kind)[0]]
    plan.machines = [...new Set(linked.filter((m): m is Machine => !!m))]
    return plan
  })

  const notes: string[] = []
  const warnings: string[] = []
  if (scripts.some((s) => /\bparking\s*\.\s*get\s*\(|\.\s*park\s*\(\s*\d/.test(s.code)))
    notes.push(
      'Parking spot numbers come from the original farm. Check that your tools are in the same spots before running.',
    )
  if (root.role === 'farm')
    notes.push('A farm plan runs the plans scheduled on your own fields. Those are not included.')
  const moved = [...graph.callers].some((c) =>
    scan(c.code, c.language).selectors.some(
      (sel) => sel.literal && moves.has(selectorKey(sel.kind, sel.ref)),
    ),
  )
  if (moved) notes.push('Machine references in the code are updated to match your machines.')

  const outside = new Set<string>()
  for (const s of scripts) {
    const refs = scan(s.code, s.language)
    for (const use of refs.uses) {
      if (graph.helperFor(s, use.value)) continue
      const own = programs.find((p) => p.name === use.value)
      if (own?.helper) outside.add(own.name)
    }
    if (!graph.callers.has(s)) continue
    for (const ref of [...refs.calls, ...refs.ids]) {
      if (graph.jobs.has(ref.value)) continue
      const own = programs.find((p) => p.scriptId === ref.value || p.name === ref.value)
      if (own?.role === 'machine') outside.add(own.name)
    }
  }
  if (outside.size)
    warnings.push(
      `This code refers to ${[...outside].map((n) => '“' + n + '”').join(', ')}, which ${outside.size === 1 ? 'is' : 'are'} not included. When run, it will use your own ${outside.size === 1 ? 'script' : 'scripts'} with that name.`,
    )
  return { scripts: planned, notes, warnings, moves }
}

export function importBundle(
  programs: Program[],
  bundle: ScriptBundle,
  rawName: string,
  target: BundleTarget,
): { programs: Program[]; program: Program; added: Program[]; message: string } {
  const checked = readBundle(bundle)
  const room = bundleRoomError(programs, checked)
  if (room) throw Error(room)
  const title = validateProgramName(programs, rawName)
  const [root] = checked.scripts
  const reserved = reservedNames(programs, checked, target.drafts)
  if (root.role === 'machine' && reserved.has(title))
    throw Error('Another script already refers to “' + title + '”. Choose another name.')

  const plan = planBundle(programs, checked, target, title)
  const graph = walk(root, checked.scripts)
  const issued: Program[] = [
    ...programs,
    ...placeholders([
      ...reserved,
      ...checked.scripts.flatMap((s) => [
        ...(s.id ? [s.id] : []),
        ...(s.code.match(/#[A-HJ-NP-Z2-9]{6}/g) ?? []),
      ]),
    ]),
  ]
  const final = new Map<BundledScript, { name: string; id?: string }>()
  for (const { source, name } of plan.scripts) {
    let id: string | undefined
    if (source.role === 'machine') {
      id = newScriptId(issued)
      issued.push({ name, code: '', fields: [], scriptId: id })
    }
    final.set(source, { name, id })
  }

  const added = plan.scripts.map(({ source, name, machines: linked }): Program => {
    const refs = scan(source.code, source.language)
    const edits: Literal[] = []
    for (const use of refs.uses) {
      const helper = graph.helperFor(source, use.value)
      const next = helper && final.get(helper)!.name
      if (next && next !== use.value) edits.push({ ...use, value: next })
    }
    if (graph.callers.has(source)) {
      for (const ref of [...refs.calls, ...refs.ids]) {
        const job = graph.jobs.get(ref.value)
        if (job) edits.push({ ...ref, value: final.get(job)!.id! })
      }
      for (const { kind, ref, literal } of refs.selectors) {
        const next = plan.moves.get(selectorKey(kind, ref))
        if (literal && next) edits.push({ ...literal, value: next })
      }
    }
    const code = rewrite(source.code, edits)
    if (code.length > MAX_CODE)
      throw Error(name + ' would be longer than 12,000 characters after updating its references.')
    const program: Program = { name, fields: [], code, language: source.language }
    if (source.role) program.role = source.role
    if (source.role === 'machine') {
      program.scriptId = final.get(source)!.id
      program.machines = linked.map((m) => m.id)
    }
    if (source.helper) program.helper = true
    return program
  })
  const more = added.length - 1
  return {
    programs: [...programs, ...added],
    program: added[0],
    added,
    message: more
      ? `${title} imported with ${more} more ${more === 1 ? 'script' : 'scripts'}`
      : `${title} imported (${languages[root.language].name})`,
  }
}

export function bundleRole(script: BundledScript, kind = script.kind) {
  if (script.helper) return 'Helper'
  if (script.role === 'field') return 'Field plan'
  if (script.role === 'farm') return 'Farm plan'
  if (script.role === 'machine')
    return kind === 'tractor'
      ? 'Tractor script'
      : kind === 'harvester'
        ? 'Harvester script'
        : 'Machine script'
  return 'Global script'
}

export function bundleOutcome({ source, machines: linked }: PlannedScript) {
  if (source.helper) return 'Helper on'
  if (source.role === 'machine')
    return linked.length
      ? 'Linked to ' + linked.map((m) => m.name).join(', ')
      : 'Unlinked, no compatible machine'
  return source.role ? 'Not scheduled' : 'Unassigned'
}
