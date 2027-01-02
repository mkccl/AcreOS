import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import {
  GeminiError,
  type CallLog,
  type GeminiOptions,
} from '../src/game/geminiTransport.server.ts'
import { adapt, firstAssignment, getHelp } from '../src/game/learn/adapt.ts'
import {
  readConfirmBody,
  readHelp,
  readLearnAccess,
  readLearnRequest,
  readLearnRetry,
  readProposal,
} from '../src/game/learn/protocol.ts'
import { sampleLearners } from '../src/game/learn/samples.ts'
import { buildExercise, generateSpecs, introSpec, readSpec } from '../src/game/learn/templates.ts'
import {
  adaptPrompt,
  helpPrompt,
  parseHelp,
  parseProposal,
  trimText,
  tutorAdapt,
  tutorHelp,
} from '../src/game/learn/tutor.server.ts'
import {
  limits,
  type AdaptRequest,
  type HelpRequest,
  type LearnService,
  type Planner,
  type Proposal,
} from '../src/game/learn/types.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const condSpec = introSpec('conditions')
const condAltSpec = generateSpecs('conditions', 1, 'test', 1)[0]

const baseHelp: HelpRequest = {
  kind: 'help',
  spec: condSpec,
  language: 'python',
  code: 'for row in field.rows:\n    pass',
  summary: 'No dry rows got water.',
  attempts: [{ code: 'pass', summary: 'Nothing happened.' }],
}

const baseAdapt: AdaptRequest = {
  kind: 'adapt',
  spec: condSpec,
  language: 'python',
  outcome: 'shortcut',
  help: 0,
  runs: 1,
  code: 'for row in field.rows:\n    if row.index in [0, 2, 3]:\n        pass',
  attempts: [],
  evidence: 'Hard-coded row numbers failed on hidden fields.',
  intent: 'repair',
  allowed: ['conditions', 'counters'],
  history: [{ concept: 'loops', variant: 0, outcome: 'solved', help: 0, runs: 1, gap: '' }],
}

const jsonReply = (payload: unknown) =>
  Response.json({
    candidates: [
      {
        finishReason: 'STOP',
        content: { parts: [{ text: JSON.stringify(payload) }] },
      },
    ],
    usageMetadata: {
      promptTokenCount: 500,
      thoughtsTokenCount: 120,
      candidatesTokenCount: 180,
      totalTokenCount: 800,
    },
  })

let sentBodies: any[]
let logs: CallLog[]
const quiet: GeminiOptions = { retryDelay: 1, log: (entry) => logs.push(entry) }

beforeEach(() => {
  sentBodies = []
  logs = []
})

function mockFetch(...replies: (() => Response)[]): typeof fetch {
  let calls = 0
  return async (_url, init) => {
    calls++
    sentBodies.push(JSON.parse(String(init?.body)))
    return replies[Math.min(calls, replies.length) - 1]()
  }
}

test('protocol validates exact keys, bounded strings, and specs strictly', () => {
  assert.deepEqual(readLearnRequest(baseHelp), baseHelp)
  assert.deepEqual(readLearnRequest(baseAdapt), baseAdapt)
  assert.equal(readConfirmBody({ confirmed: true }), true)
  assert.equal(readConfirmBody({ confirmed: true, extra: 1 }), false)
  assert.equal(readConfirmBody({ confirmed: false }), false)

  const token = 'a'.repeat(43)
  assert.deepEqual(readLearnRetry({ retry: token, failure: 'Visible field failed.' }), {
    retry: token,
    failure: 'Visible field failed.',
  })
  for (const badRetry of [
    null,
    { retry: 'short', failure: 'x' },
    { retry: token, failure: '   ' },
    { retry: token, failure: 'x'.repeat(limits.failure + 1) },
    { retry: token, failure: 'ok', extra: true },
  ])
    assert.equal(readLearnRetry(badRetry), undefined)

  for (const badReq of [
    null,
    [],
    { ...baseHelp, extra: 1 },
    { ...baseHelp, language: 'ruby' },
    { ...baseHelp, code: 'x'.repeat(limits.code + 1) },
    { ...baseHelp, summary: 'x'.repeat(limits.summary + 1) },
    { ...baseHelp, attempts: Array(limits.attempts + 1).fill({ code: '', summary: '' }) },
    { ...baseHelp, attempts: [{ code: '', summary: '', extra: 1 }] },
    { ...baseHelp, spec: { ...condSpec, layout: [0, 0] } },
    { ...baseHelp, spec: { ...condSpec, extra: 1 } },
    { ...baseAdapt, extra: 1 },
    { ...baseAdapt, outcome: 'failed' },
    { ...baseAdapt, help: 4 },
    { ...baseAdapt, runs: -1 },
    { ...baseAdapt, intent: 'start' },
    { ...baseAdapt, allowed: [] },
    { ...baseAdapt, allowed: ['conditions', 'conditions'] },
    { ...baseAdapt, allowed: ['unknown'] },
    { ...baseAdapt, evidence: 'x'.repeat(limits.failure + 1) },
    { ...baseAdapt, history: Array(limits.history + 1).fill(baseAdapt.history[0]) },
    { ...baseAdapt, history: [{ ...baseAdapt.history[0], gap: 'x'.repeat(limits.gap + 1) }] },
  ])
    assert.equal(readLearnRequest(badReq), undefined, JSON.stringify(badReq))

  assert.deepEqual(readLearnAccess({ session: 'abc', confirmed: true, guest: true, left: 20 }), {
    session: 'abc',
    confirmed: true,
    guest: true,
    left: 20,
  })
  assert.equal(
    readLearnAccess({ session: 'abc', confirmed: true, guest: true, left: -1 }),
    undefined,
  )
  assert.equal(
    readLearnAccess({ session: 'abc', confirmed: true, guest: true, left: 5, extra: 1 }),
    undefined,
  )

  const validHelp = {
    question: 'Which property tells you if a row is dry?',
    hint: 'Check row.needs_water inside the loop.',
    line: 2,
    rows: [3, 1],
    solution: buildExercise(condSpec).solution.python,
  }
  assert.deepEqual(readHelp(validHelp, { code: baseHelp.code, rows: condSpec.layout.length }), {
    ...validHelp,
    rows: [1, 3],
  })
  assert.equal(readHelp({ ...validHelp, line: 99 }, { code: baseHelp.code, rows: 6 }), undefined)
  assert.equal(readHelp({ ...validHelp, rows: [7] }, { code: baseHelp.code, rows: 6 }), undefined)

  const validProp: Proposal = {
    gap: 'Hard-coded dry row positions',
    candidates: [
      {
        spec: condAltSpec,
        reason: 'Tests dry crop check on a rearranged field.',
        solution: buildExercise(condAltSpec).solution.python,
      },
    ],
  }
  assert.deepEqual(readProposal(validProp, ['conditions']), validProp)
  assert.equal(readProposal(validProp, ['loops']), undefined)
  assert.equal(readProposal({ ...validProp, candidates: [] }, ['conditions']), undefined)
})

test('trimText trims prose at sentence or word boundaries', () => {
  assert.equal(trimText('  Short text.  ', 40), 'Short text.')
  assert.equal(
    trimText('First sentence. Second sentence is much longer than allowed.', 25),
    'First sentence.',
  )
  assert.equal(
    trimText('Check every row using row.needs_water instead of fixed indexes today', 40),
    'Check every row using row.needs_water',
  )
  assert.equal(trimText('   ', 20), undefined)
  assert.equal(trimText(123, 20), undefined)
})

test('prompts keep learner content out of systemInstruction and include worked examples', async () => {
  const secretHelp: HelpRequest = {
    ...baseHelp,
    code: '# SECRET_LEARNER_CODE\npass',
    summary: 'SECRET_SUMMARY_TEXT',
    attempts: [{ code: 'SECRET_ATTEMPT_CODE', summary: 'SECRET_ATTEMPT_SUMMARY' }],
  }
  const sysHelp = helpPrompt(secretHelp)
  assert.doesNotMatch(sysHelp, /SECRET_/)
  assert.match(sysHelp, /Exercise \(ground truth JSON\)/)
  assert.match(sysHelp, /Template rules/)
  assert.match(sysHelp, /Course API/)

  const secretAdapt: AdaptRequest = {
    ...baseAdapt,
    code: '# SECRET_ADAPT_CODE',
    evidence: 'SECRET_EVIDENCE_TEXT',
    attempts: [{ code: 'SECRET_ATTEMPT', summary: 'SECRET_FAIL' }],
    history: [
      { concept: 'loops', variant: 0, outcome: 'solved', help: 1, runs: 2, gap: 'SECRET_GAP' },
    ],
  }
  const sysAdapt = adaptPrompt(secretAdapt)
  assert.doesNotMatch(sysAdapt, /SECRET_/)
  assert.match(sysAdapt, /## Concept: conditions/)
  assert.match(sysAdapt, /## Concept: counters/)
  assert.match(sysAdapt, /Variant 0 example spec:/)
  assert.match(sysAdapt, /Variant 1 example spec:/)
  assert.match(sysAdapt, /Reference solution \(Python\):/)

  // Verify default thinking levels: 'low' for help, 'medium' for adapt, unless overridden.
  const helpAnswer = {
    question: 'What changes between fields?',
    hint: 'Use row.needs_water in your if check.',
    line: 2,
    rows: [1, 3],
    solution: buildExercise(condSpec).solution.python,
  }
  await tutorHelp(
    secretHelp,
    'key',
    'gemini-4-hydrogen',
    mockFetch(() => jsonReply(helpAnswer)),
    quiet,
  )
  assert.equal(sentBodies[0].generationConfig.thinkingConfig.thinkingLevel, 'LOW')
  assert.doesNotMatch(sentBodies[0].systemInstruction.parts[0].text, /SECRET_/)
  assert.match(sentBodies[0].contents[0].parts[0].text, /SECRET_LEARNER_CODE/)

  await tutorHelp(
    secretHelp,
    'key',
    'gemini-4-hydrogen',
    mockFetch(() => jsonReply(helpAnswer)),
    { ...quiet, thinking: 'high' },
  )
  assert.equal(sentBodies[1].generationConfig.thinkingConfig.thinkingLevel, 'HIGH')

  const propAnswer = {
    gap: 'Hard-coded dry row indices',
    candidates: [
      {
        spec: condAltSpec,
        reason: 'Moves dry rows and adds another crop.',
        solution: buildExercise(condAltSpec).solution.python,
      },
    ],
  }
  await tutorAdapt(
    secretAdapt,
    'key',
    'gemini-4-hydrogen',
    mockFetch(() => jsonReply(propAnswer)),
    quiet,
  )
  assert.equal(sentBodies[2].generationConfig.thinkingConfig.thinkingLevel, 'MEDIUM')
  assert.doesNotMatch(sentBodies[2].systemInstruction.parts[0].text, /SECRET_/)
  assert.match(sentBodies[2].contents[0].parts[0].text, /SECRET_EVIDENCE_TEXT/)
})

test('parseHelp trims overlong prose, clamps line and filters rows', () => {
  const longQuestion =
    'Look at the rows you check. ' +
    'Which property stays true when dry rows move around? '.repeat(6)
  const parsed = parseHelp(
    {
      question: longQuestion,
      hint: 'Check row.needs_water inside the loop.',
      line: 99,
      rows: [4, 2, 2, 0, 99],
      solution: buildExercise(condSpec).solution.python,
    },
    baseHelp,
  )
  assert.ok(parsed.question.length <= limits.question)
  assert.equal(parsed.line, 0)
  assert.deepEqual(parsed.rows, [2, 4])
})

test('parseProposal drops individually invalid candidates and trims overlong gap/reason', () => {
  const validSpec = generateSpecs('conditions', 0, 'other', 1)[0]
  const raw = {
    gap:
      'Hard-coded row numbers. ' +
      'Extra explanation that goes past the character limit. '.repeat(5),
    candidates: [
      // Invalid: repeats the exact finished exercise.
      {
        spec: condSpec,
        reason: 'Same field.',
        solution: buildExercise(condSpec).solution.python,
      },
      // Invalid: concept not in allowed list.
      {
        spec: introSpec('sorting'),
        reason: 'Wrong concept.',
        solution: buildExercise(introSpec('sorting')).solution.python,
      },
      // Valid!
      {
        spec: validSpec,
        reason: 'Rearranges dry rows. ' + 'More words beyond the limit. '.repeat(15),
        solution: buildExercise(validSpec).solution.python,
      },
    ],
  }
  const { proposal, problem } = parseProposal(raw, baseAdapt)
  assert.equal(problem, '')
  assert.ok(proposal)
  assert.ok(proposal.gap.length <= limits.gap)
  assert.equal(proposal.candidates.length, 1)
  assert.deepEqual(proposal.candidates[0].spec, validSpec)
  assert.ok(proposal.candidates[0].reason.length <= limits.reason)
})

test('tutorAdapt does one internal re-ask when all candidates are invalid', async () => {
  const invalidPayload = {
    gap: 'Hard-coded rows',
    candidates: [
      { spec: { ...condSpec, layout: [9, 9] }, reason: 'Broken spec.', solution: 'pass' },
    ],
  }
  const validPayload = {
    gap: 'Hard-coded row indexes',
    candidates: [
      {
        spec: condAltSpec,
        reason: 'Adds a second crop and moves dry rows.',
        solution: buildExercise(condAltSpec).solution.python,
      },
    ],
  }
  const result = await tutorAdapt(
    baseAdapt,
    'key',
    'gemini-4-hydrogen',
    mockFetch(
      () => jsonReply(invalidPayload),
      () => jsonReply(validPayload),
    ),
    quiet,
  )
  assert.equal(sentBodies.length, 2)
  assert.match(sentBodies[1].systemInstruction.parts[0].text, /no valid candidates/)
  assert.equal(result.candidates.length, 1)
  assert.deepEqual(result.candidates[0].spec, condAltSpec)

  // Fails if the single internal re-ask is still invalid (no third attempt).
  sentBodies = []
  await assert.rejects(
    tutorAdapt(
      baseAdapt,
      'key',
      'gemini-4-hydrogen',
      mockFetch(() => jsonReply(invalidPayload)),
      quiet,
    ),
    (error) => error instanceof GeminiError && error.reason === 'invalid_lesson',
  )
  assert.equal(sentBodies.length, 2)
})

test('end-to-end adapt() and getHelp() with real simulator and simulated Gemini upstream', async () => {
  const runners = {
    python: pythonRunner(await (loadMicroPython as () => Promise<any>)()),
    typescript: await loadTypeScript(),
  }
  const plan: Planner = async (request) => {
    try {
      const steps = compilePlan(runners, request.code, request.farm, {
        language: request.language,
        fieldId: request.fieldId,
        programs: request.programs,
        fromGarage: request.fromGarage,
        program: request.program,
        machineId: request.machineId,
      })
      return { steps }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }

  // Build two contrasting real follow-up specs for Learner A (shortcut) and Learner B (helped).
  const rearrangedV0 = readSpec({
    concept: 'conditions',
    variant: 0,
    crop: 'wheat',
    layout: [0, 1, 0, 0, 1, 1],
    target: 0,
  })!
  const variant1 = readSpec({
    concept: 'conditions',
    variant: 1,
    crop: 'corn',
    layout: [0, 1, 2, 1, 0, 2],
    target: 0,
  })!

  const makeService = (send: typeof fetch): LearnService => ({
    async ask(request) {
      if (request.kind === 'help') {
        const answer = await tutorHelp(request, 'key', 'gemini-4-hydrogen', send, quiet)
        return {
          answer: answer as any,
          retry: (failure) =>
            tutorHelp(request, 'key', 'gemini-4-hydrogen', send, quiet, {
              solution: answer.solution,
              failure,
            }) as any,
        }
      }
      const answer = await tutorAdapt(request, 'key', 'gemini-4-hydrogen', send, quiet)
      return {
        answer: answer as any,
        retry: (failure) =>
          tutorAdapt(request, 'key', 'gemini-4-hydrogen', send, quiet, {
            candidates: answer.candidates,
            failure,
          }) as any,
      }
    },
  })

  // Sample Learner A (shortcut in Python): first candidate has broken solution, second passes!
  const shortcutRecord = sampleLearners[0].record('python')
  const aResult = await adapt([shortcutRecord], {
    plan,
    service: makeService(
      mockFetch(() =>
        jsonReply({
          gap: 'Hard-coded row numbers instead of checking moisture',
          candidates: [
            {
              spec: condAltSpec,
              reason: 'Wrong solution to verify simulator candidate fallback.',
              solution: 'pass',
            },
            {
              spec: rearrangedV0,
              reason: 'Moves dry rows to indexes 1, 4 and 5 so hard-coded indexes fail.',
              solution: buildExercise(rearrangedV0).solution.python,
            },
          ],
        }),
      ),
    ),
  })
  assert.ok(aResult)
  assert.equal(aResult.source, 'gemini')
  assert.deepEqual(aResult.spec, rearrangedV0)
  assert.equal(aResult.proof?.rejected, 1)
  assert.equal(aResult.proof?.retried, false)
  assert.equal(aResult.proof?.previous.passed, false)

  // Sample Learner B (general solution with full help in TypeScript):
  // first proposal returns variant 0 (previous code still passes!) -> triggers single retry -> variant 1 passes!
  const helpedRecord = sampleLearners[1].record('typescript')
  const bResult = await adapt([helpedRecord], {
    plan,
    service: makeService(
      mockFetch(
        () =>
          jsonReply({
            gap: 'Needed full solution for moisture check',
            candidates: [
              {
                spec: rearrangedV0,
                reason: 'Same variant; previous general script still passes.',
                solution: buildExercise(rearrangedV0).solution.typescript,
              },
            ],
          }),
        () =>
          jsonReply({
            gap: 'Needed full solution for moisture check',
            candidates: [
              {
                spec: variant1,
                reason: 'Adds crop filtering so previous single-condition code fails.',
                solution: buildExercise(variant1).solution.typescript,
              },
            ],
          }),
      ),
    ),
  })
  assert.ok(bResult)
  assert.equal(bResult.source, 'gemini')
  assert.deepEqual(bResult.spec, variant1)
  assert.equal(bResult.proof?.retried, true)
  assert.equal(bResult.proof?.previous.passed, false)
  // Retry prompt saw previousFailed in user message only, not system prompt.
  const retryBody = sentBodies.at(-1)!
  assert.ok(retryBody.contents[0].parts[0].text.includes('previousFailed'))
  assert.doesNotMatch(retryBody.systemInstruction.parts[0].text, /The previous script still passes/)

  // getHelp() in Python: first solution fails simulator -> retries -> passes!
  const ex = buildExercise(condSpec)
  const assign = firstAssignment('conditions', 'python')
  const helpResult = await getHelp(
    ex,
    assign,
    ex.starter.python,
    'Only watered one row.',
    [{ code: ex.starter.python, summary: 'Only watered one row.' }],
    {
      plan,
      service: makeService(
        mockFetch(
          () =>
            jsonReply({
              question: 'Which rows should your loop check?',
              hint: 'Check row.needs_water inside a loop over field.rows.',
              line: 1,
              rows: [1, 3, 4],
              solution: ex.starter.python,
            }),
          () =>
            jsonReply({
              question: 'Which rows should your loop check?',
              hint: 'Check row.needs_water inside a loop over field.rows.',
              line: 1,
              rows: [1, 3, 4],
              solution: ex.solution.python,
            }),
        ),
      ),
    },
  )
  assert.equal(helpResult.source, 'gemini')
  assert.equal(helpResult.solutionSource, 'gemini')
  assert.equal(helpResult.fallback, '')
})
