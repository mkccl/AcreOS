import { guidance } from './dayLesson.ts'
import {
  canDispatch,
  garaged,
  SECTIONS,
  SHIFT_MINUTES,
  tractors,
  workMinutes,
  type Farm,
} from './farm.ts'
import { rowYield } from './growing.ts'
import type { Harvester } from './harvesters.ts'
import type { Language } from './language.ts'
import { room } from './logistics.ts'
import type { FleetRole } from './machineExamples.ts'
import { advise, mission, skipsRows } from './scripts.ts'

export type Question = {
  question: string
  choices: [string, string]
  correct: 0 | 1
  explanation: string
}

export type Lesson = {
  note: string
  code: string
  // The editor and field both count from one. Zero means no source line.
  line: number
  rows: number[]
  quiz?: Question
  // The player writes this script, so the finished one is only a fallback.
  solution?: boolean
  // Advice only. No ready-made script fits this kind of file.
  noFix?: boolean
  // An exercise's own hints, gentlest first.
  hints?: string[]
  // The called file that line and code refer to. Absent for the open script.
  file?: string
}

const harvestScripts: Record<Language, string> = {
  python: `# Harvest every ripe row.
tractor.drive_to_field()

for row in field.rows:
    if row.state == RowState.Ripe:
        tractor.move(row)
        for step in tractor.route:
            tractor.move(step)
            tractor.work(row)`,
  typescript: `// Harvest every ripe row.
tractor.driveToField();

for (const row of field.rows) {
  if (row.state !== RowState.Ripe) continue;
  tractor.move(row);
  for (const step of tractor.route) {
    tractor.move(step);
    tractor.work(row);
  }
}`,
}

const syntax = {
  python: {
    comment: /#.*$/,
    rows: /^for\s+(\w+)\s+in\s+field\.rows\s*:$/,
    route: /^for\s+(\w+)\s+in\s+tractor\.route\s*:$/,
    slice: /tractor\.route\s*(\[\s*(-?\d*)\s*:\s*(-?\d*)\s*(?::\s*(\d*)\s*)?\])/,
    drive: /^tractor\.drive_to_field\(\s*\)$/,
    log: /^print\(.*\)$/,
    guard: /^if\s+(.+?)\s*:\s*(continue)?$/,
    canWork: 'can_work',
    ready: 'is_ready',
    end: '',
  },
  typescript: {
    comment: /\/\/.*$/,
    rows: /^for\s*\(\s*(?:const|let|var)\s+(\w+)\s+of\s+field\.rows\s*\)\s*\{$/,
    route: /^for\s*\(\s*(?:const|let|var)\s+(\w+)\s+of\s+tractor\.route\s*\)\s*\{$/,
    slice: /tractor\.route\s*(\.slice\(\s*(-?\d+)\s*(?:,\s*(-?\d+)\s*)?\))/,
    drive: /^tractor\.driveToField\(\s*\);?$/,
    log: /^console\.log\(.*\);?$/,
    guard: /^if\s*\((.+)\)\s*(?:\{|(continue);?)$/,
    canWork: 'canWork',
    ready: 'isReady',
    end: ';',
  },
}

const strip = (code: string, language: Language) =>
  code.split('\n').map((text) => text.replace(syntax[language].comment, '').trimEnd())

// How many steps of a fresh row's route a slice keeps.
function kept(language: Language, from: string, to: string, by = '') {
  const bound = (text: string, fallback: number) => {
    if (!text) return fallback
    const n = Number(text)
    return Math.min(SECTIONS, Math.max(0, n < 0 ? SECTIONS + n : n))
  }
  const start = bound(from, 0)
  const span = Math.max(0, bound(to, SECTIONS) - start)
  const step = language === 'python' && by ? Number(by) || 1 : 1
  return { start, step, count: Math.ceil(span / step) }
}

// The lines inside the loop that opens at `at`, as an exclusive end.
function bodyEnd(lines: string[], at: number, language: Language) {
  const depth = (text: string) => text.length - text.trimStart().length
  if (language === 'python') {
    let end = at + 1
    for (let i = at + 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue
      if (depth(lines[i]) <= depth(lines[at])) break
      end = i + 1
    }
    return end
  }
  let open = 0
  for (let i = at; i < lines.length; i++) {
    for (const c of lines[i]) open += c === '{' ? 1 : c === '}' ? -1 : 0
    if (open <= 0) return i
  }
  return lines.length
}

// Whether a script is one plain harvest loop that finishes every ripe row.
// This check cannot run code, so less familiar scripts get a ready-made loop.
function plainHarvest(code: string, language: Language) {
  const s = syntax[language]
  const python = language === 'python'
  const call = (text: string, name: string) =>
    new RegExp(`^tractor\\.${name}\\(\\s*(\\w*)\\s*\\)${python ? '' : ';?'}$`).exec(text)?.[1]
  let row = ''
  let step = ''
  let outside = false
  let moved = false
  let guarded = false
  let crossed = false
  let worked = false
  for (const raw of strip(code, language)) {
    const text = raw.trim()
    if (!text || s.log.test(text) || (!python && text === '}')) continue
    if (s.drive.test(text) || call(text, 'park') === '') {
      outside = s.drive.test(text)
      continue
    }
    const outer = s.rows.exec(text)
    if (outer) {
      if (row) return false
      row = outer[1]
      continue
    }
    if (!row) return false
    const guard = s.guard.exec(text)
    if (guard) {
      const test = guard[1].replace(/\s+/g, '')
      const checks = [`tractor.${s.canWork}(${row})`, `tractor.${s.canWork}()`]
      const flags = [`${row}.${s.ready}`, ...checks]
      const ripe = guard[2]
        ? [
            `${row}.state${python ? '!=' : '!=='}RowState.Ripe`,
            ...flags.map((flag) => (python ? 'not' : '!') + flag),
          ]
        : [`${row}.state${python ? '==' : '==='}RowState.Ripe`, ...flags]
      if (step || !ripe.includes(test) || (test.includes('tractor.') && !moved)) return false
      guarded = true
      continue
    }
    if (!outside) return false
    const target = call(text, 'move')
    const inner = s.route.exec(text)
    const work = call(text, 'work') ?? (call(text, 'harvest') || undefined)
    if (target === row && !step) moved = true
    else if (inner && !step && moved && guarded) step = inner[1]
    else if (step && target === step) crossed = true
    else if (crossed && (work === '' || work === row)) {
      crossed = false
      worked = true
    } else return false
  }
  return worked
}

const rowList = (rows: number[]) =>
  rows.length === 1 ? `Row ${rows[0]}` : `Rows ${rows.slice(0, -1).join(', ')} and ${rows.at(-1)}`

// Diagnoses the silent harvest bugs of a field where the tractor itself harvests,
// as on /debug. Farms with a parking yard send a separate harvester.
function harvestLesson(
  farm: Farm,
  fieldId: number,
  language: Language,
  code: string,
): Lesson | undefined {
  const field = farm.fields[fieldId]
  if (farm.parking || field?.tool !== 'harvester') return
  const ripe = field.rows.flatMap((row, i) => (row.state === 'ripe' ? [i + 1] : []))
  if (!ripe.length) return
  const rows = ripe.map((n) => field.rows[n - 1])
  // Leave blocked harvests, such as full storage, to the usual advice.
  if (!mission(farm, fieldId, language).code.startsWith('farm.harvest(')) return
  if (rows.some((row) => !canDispatch(farm, row, false))) return
  if (rows.reduce((sum, row) => sum + rowYield(row, field), 0) > room(farm, fieldId)) return
  const start = garaged(field)
  const { travel } = tractors[field.tractor]
  // Scripts that park after every row pay for a trip each time.
  const trips = code.includes('tractor.park(') ? ripe.length : 1
  const minutes = ripe.reduce(
    (sum, n) => sum + workMinutes({ ...start, last: n - 1, position: 0 }, n - 1),
    trips * 2 * travel,
  )
  if (!farm.runLimits?.shift && start.minutes + minutes > SHIFT_MINUTES) return

  const s = syntax[language]
  const lines = code.split('\n')
  const bare = strip(code, language)
  const fix = (edited: string[]) => {
    const next = edited.join('\n')
    return plainHarvest(next, language) ? next : harvestScripts[language]
  }
  const advice = (next: string, edit: string) =>
    next === harvestScripts[language] ? 'The suggested loop harvests every ripe row in full.' : edit

  const partial = ripe.filter((n) => field.rows[n - 1].progress?.sections.length)
  const one = (list: number[]) => list.length === 1

  const at = bare.findIndex((text) => s.slice.test(text))
  const cut = at < 0 ? null : s.slice.exec(bare[at])
  const slice = cut && kept(language, cut[2], cut[3] ?? '', cut[4])
  if (cut && slice && slice.count < SECTIONS) {
    const marked = partial.length ? partial : ripe
    const next = fix(
      lines.map((text, i) => (i === at ? text.replace(cut[0], 'tractor.route') : text)),
    )
    const { count } = slice
    const prefix = slice.start === 0 && slice.step === 1 && count > 0
    return {
      rows: marked,
      line: at + 1,
      code: next,
      note: partial.length
        ? `${rowList(marked)} ${one(marked) ? 'is' : 'are'} only partly harvested and gave no crates.`
        : 'Look at how far the tractor drives along each row.',
      quiz: {
        question: prefix
          ? `What do you get when the tractor stops after ${count} of a row's ${SECTIONS} sections?`
          : `What do you get when the tractor skips part of a ${SECTIONS}-section row?`,
        choices: ['Part of the harvest', 'Nothing, the row stays ripe'],
        correct: 1,
        explanation:
          `A row gives its crates only once all ${SECTIONS} sections are harvested. ` +
          advice(next, `Remove \`${cut[1]}\` so the loop covers all of \`tractor.route\`.`),
      },
    }
  }

  for (let i = 0; i < bare.length; i++) {
    const row = s.rows.exec(bare[i].trim())?.[1]
    if (!row) continue
    const end = bodyEnd(bare, i, language)
    const body = bare.slice(i + 1, end).join('\n')
    if (!/tractor\.(work|harvest)\(/.test(body)) continue
    const inner = bare
      .slice(i + 1, end)
      .map((text) => s.route.exec(text.trim())?.[1])
      .find(Boolean)
    const moves = [...body.matchAll(/tractor\.move\(\s*([^)]*?)\s*\)/g)].map((m) => m[1])
    const along = (target: string) =>
      target === inner ||
      /^Direction\.(Left|Right)$|^["'](left|right)["']$|^tractor\.route\[/.test(target)
    if (!moves.every(along)) continue
    // A helper of the player's own may move the tractor.
    const calls = [...body.matchAll(/(?<![\w.])(\w+)\s*\(/g)].map((m) => m[1])
    if (calls.some((name) => !['if', 'for', 'while', 'print', 'range', 'len'].includes(name)))
      continue
    const first = bare.findIndex(
      (text, n) =>
        n > i &&
        n < end &&
        /tractor\.(can_?[wW]ork|route|move|work|harvest|row|position)/.test(text),
    )
    if (first < 0) continue
    const spot = /^\s*(\}\s*)?(elif|else)\b/.test(bare[first])
      ? bare.findIndex((text, n) => n > i && !!text.trim())
      : first
    const indent = bare[spot].match(/^\s*/)![0]
    const edited = [...lines]
    edited.splice(spot, 0, `${indent}tractor.move(${row})${s.end}`)
    const next = fix(edited)
    const before = bare[spot].includes(`tractor.${s.canWork}`)
      ? `\`tractor.${s.canWork}()\``
      : '`tractor.route`'
    return {
      rows: ripe,
      line: spot + 1,
      code: next,
      note:
        ripe.length < field.rows.length
          ? `${rowList(ripe)} ${one(ripe) ? 'is' : 'are'} still ripe after the loop went over every row.`
          : 'Look at where the tractor stands on each pass of the loop.',
      quiz: {
        question: `When \`${row}\` changes to the next row in this loop, where does the tractor work?`,
        choices: ['On the same row as before', 'On the next row'],
        correct: 0,
        explanation:
          `The loop changes \`${row}\`, but the tractor stays where it is. ` +
          advice(next, `Add \`tractor.move(${row})\` inside the loop before ${before}.`),
      },
    }
  }

  if (!partial.length) return
  const work = bare.findIndex((text) => /tractor\.(work|harvest)\(/.test(text))
  if (work < 0) return
  let loop = work
  while (loop > 0 && !/^\s*(for|while)\b/.test(bare[loop])) loop--
  if (!/^\s*(for|while)\b/.test(bare[loop])) loop = work
  const done = field.rows[partial[0] - 1].progress!.sections.length
  return {
    rows: partial,
    line: loop + 1,
    code: harvestScripts[language],
    note: `${rowList(partial)} ${one(partial) ? 'is' : 'are'} only partly harvested and gave no crates.`,
    quiz: {
      question: `Row ${partial[0]} has ${done} of ${SECTIONS} sections harvested. What does it give now?`,
      choices: ['Part of the harvest', 'Nothing, the row stays ripe'],
      correct: 1,
      explanation: `A row gives its crates only once all ${SECTIONS} sections are harvested. Loop over all of \`tractor.route\` to finish the remaining sections.`,
    },
  }
}

export function localLesson(
  farm: Farm,
  fieldId: number,
  language: Language,
  code: string,
  error: string,
  teach = false,
  role?: FleetRole,
  machine?: Harvester,
): Lesson {
  const hint = advise(farm, code, error, fieldId, language, role, machine)
  const errorLine = Number(error.match(/^Line (\d+)/)?.[1]) || 0
  const line = errorLine <= code.split('\n').length ? errorLine : 0
  if (role && role !== 'global' && role !== 'tractor') return { ...hint, line }
  const goal = teach && role !== 'tractor' ? guidance(farm, fieldId, language) : undefined
  if (goal?.lesson)
    return {
      note: (error ? error + ' ' : '') + goal.description,
      code: goal.code,
      line,
      rows: [],
    }
  // Only /debug asks without a role, so hints on regular farms stay as they are.
  if (!role && !error && !skipsRows(code, language)) {
    const harvest = harvestLesson(farm, fieldId, language, code)
    if (harvest) return harvest
  }
  if (error || hint.noFix || !hint.rows.length || !skipsRows(code, language)) {
    return { ...hint, line }
  }
  const python = language === 'python'
  const lines = code.split('\n')
  const skip = python
    ? /^\s*for row in field\.rows\[::2\]:/
    : /^\s*if \(row\.index % 2 === 1\) continue;?\s*$/
  const index = lines.findIndex((text) => skip.test(text))
  if (index < 0) return { ...hint, line: 0 }
  if (python) lines[index] = lines[index].replace('[::2]', '')
  else lines.splice(index, 1)
  return {
    rows: hint.rows,
    line: index + 1,
    code: lines.join('\n'),
    note: 'Look at the spacing between the unfinished rows.',
    quiz: python
      ? {
          question: 'What does the 2 in [::2] control?',
          choices: ['The first row', 'The step between rows'],
          correct: 1,
          explanation:
            'A step of two visits every other row. Loop over field.rows directly and keep the state check so you skip finished work.',
        }
      : {
          question: 'Which indexes does this continue skip?',
          choices: ['Odd indexes', 'Even indexes'],
          correct: 0,
          explanation:
            'Indexes start at zero. Skipping odd indexes leaves rows 2, 4, 6 and so on. Remove that continue and keep the state check.',
        },
  }
}

// Show the smallest contiguous replacement, including unchanged context between
// edits. The full proposed script stays available for inspection.
export function scriptChange(source: string, proposal: string) {
  if (source === proposal) return
  const before = source.split('\n')
  const after = proposal.split('\n')
  let first = 0
  let end = before.length
  let to = after.length
  while (first < end && first < to && before[first] === after[first]) first++
  while (end > first && to > first && before[end - 1] === after[to - 1]) {
    end--
    to--
  }
  return { line: first + 1, removed: before.slice(first, end), added: after.slice(first, to) }
}
