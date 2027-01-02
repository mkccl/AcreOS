import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plan } from './fixtures/learn-planner.mjs'
import { planRequest } from '../src/game/planRequest.ts'
import { concepts, courseCrops, limits } from '../src/game/learn/types.ts'
import {
  buildExercise,
  courseApi,
  describeExercise,
  generateSpecs,
  introSpec,
  readSpec,
  specId,
  templateGuide,
} from '../src/game/learn/templates.ts'
import { grade, runOnce, evidenceOf } from '../src/game/learn/verify.ts'
import { adapt, adaptRequest, firstAssignment, getHelp } from '../src/game/learn/adapt.ts'
import {
  masteryOf,
  nextStep,
  summarize,
  saveRecords,
  loadRecords,
  exportReport,
} from '../src/game/learn/learner.ts'
import { sampleLearners, sampleSpec } from '../src/game/learn/samples.ts'

const languages = ['python', 'typescript']
const checkCopy = ({ progress, feedback }) => {
  assert.ok(progress.length && progress.length <= 28, progress)
  assert.ok(feedback.length && feedback.length <= 140, feedback)
}

function validate(spec) {
  const clean = readSpec(spec)
  assert.deepEqual(clean, spec)
  assert.notEqual(clean.layout, spec.layout)
  const exercise = buildExercise(spec)
  assert.equal(exercise.id, specId(clean))
  assert.ok(exercise.title.length && exercise.title.length <= 28)
  assert.ok(exercise.goal.length && exercise.goal.length <= 130)
  assert.equal(exercise.facts.length, spec.layout.length)
  const start = exercise.start()
  const before = structuredClone(start)
  assert.equal(start.fields[0].last, 'entrance')
  assert.equal(start.tractorHarvest, true)
  assert.equal(start.fields[0].wide, false)
  const result = exercise.check(start)
  assert.equal(result.done, false)
  checkCopy(result)
  assert.deepEqual(start, before)
  assert.notEqual(start.fields[0], exercise.start().fields[0])
  assert.ok([2, 3].includes(exercise.hidden.length))
  const ids = new Set([exercise.id])
  for (const hidden of exercise.hidden) {
    assert.deepEqual(readSpec(hidden), hidden)
    assert.equal(buildExercise(hidden).goal, exercise.goal)
    assert.equal(ids.has(specId(hidden)), false)
    ids.add(specId(hidden))
  }
  return exercise
}

for (const concept of concepts) {
  test(concept + ' has deterministic, valid specs and matching model instructions', () => {
    validate(introSpec(concept))
    for (const variant of [0, 1]) {
      const specs = generateSpecs(concept, variant, 'many', 60)
      assert.deepEqual(specs, generateSpecs(concept, variant, 'many', 60))
      assert.ok(new Set(specs.map(specId)).size >= 5)
      for (const spec of specs) validate(spec)
    }
    for (const language of languages) {
      const intro = introSpec(concept)
      const guide = templateGuide(concept, language)
      const examples = guide
        .split('\n')
        .slice(-2)
        .map((line) => readSpec(JSON.parse(line)))
      assert.deepEqual(
        examples.map((spec) => spec.variant),
        [0, 1],
      )
      assert.equal(
        describeExercise(intro, language).solution,
        buildExercise(intro).solution[language],
      )
      assert.ok(courseApi(language, courseCrops).includes('tractor.route'))
    }
  })
  for (const language of languages) {
    test(`${concept} in ${language} passes visible and hidden fields, starters and naive answers fail`, async () => {
      for (const variant of [0, 1]) {
        const specs = generateSpecs(concept, variant, 'runtimes', 7)
        if (!variant) specs.push(introSpec(concept))
        for (const spec of specs) {
          const e = buildExercise(spec)
          const result = await grade(e, e.solution[language], language, plan)
          assert.equal(result.verdict, 'solved', JSON.stringify({ spec, result }))
          assert.equal(result.hidden.length, e.hidden.length)
          assert.equal(evidenceOf(result), '')
          checkCopy(result.visible)
          const starter = await grade(e, e.starter[language], language, plan)
          assert.equal(starter.verdict, 'failed', e.id)
          assert.equal(starter.visible.error, undefined, e.id)
          assert.deepEqual(starter.hidden, [])
          checkCopy(starter.visible)
          if (variant) {
            // Keep the crop and target the same so the twist itself must trip up variant 0.
            const basic = buildExercise({
              ...introSpec(concept),
              crop: spec.crop,
              target: spec.target,
            })
            assert.equal(
              (await runOnce(e, basic.solution[language], language, plan)).passed,
              false,
              e.id,
            )
          }
        }
      }
    })
  }
}

test('invalid, trivial, ambiguous and unsolvable specs are rejected', () => {
  const loops = introSpec('loops')
  for (const invalid of [
    null,
    {},
    1,
    [loops],
    { ...loops, extra: 1 },
    { ...loops, layout: Array(4) },
    { ...loops, concept: 'toString' },
    { ...loops, crop: 'pea' },
    { ...loops, variant: '0' },
    { ...loops, target: 0.1 },
    { ...loops, layout: [0, 0, 0] },
    { ...loops, layout: Array(11).fill(0) },
    { ...loops, layout: [0, 0, 1, 0] },
    { ...loops, layout: [0, 0, NaN, 0] },
    { ...introSpec('conditions'), layout: [1, 0, 0, 0] },
    { ...introSpec('conditions'), variant: 1 },
    { ...introSpec('counters'), target: 4 },
    { ...introSpec('counters'), layout: [1, 1, 1, 1, 1] },
    { ...introSpec('filters'), layout: [0, 0, 0, 0] },
    { ...introSpec('filters'), variant: 1, layout: [0, 0, 1, 4] },
    { ...introSpec('sorting'), layout: [1, 2, 2, 4] },
    { ...introSpec('sorting'), layout: [1, 2, 3, 6] },
    { ...introSpec('while'), variant: 1, layout: [0, 0, 0, 1, 0] },
    { ...introSpec('while'), variant: 1, layout: [1, 0, 0, 0] },
  ])
    assert.equal(readSpec(invalid), undefined, JSON.stringify(invalid))
})

test('checks reject changes to the field, other rows, sales, upgrades, purchases and waiting without mutation', async () => {
  for (const concept of concepts) {
    const e = buildExercise(introSpec(concept))
    const farm = e.start()
    const { steps } = await plan(
      planRequest({
        code: e.solution.python,
        language: 'python',
        farm,
        programs: [],
        fieldId: 0,
        practice: true,
      }),
    )
    const after = steps.at(-1).state
    const snapshot = structuredClone(after)
    assert.equal(e.check(after, steps).done, true)
    assert.deepEqual(after, snapshot)
    for (const kind of ['sell', 'buy', 'buy_harvester', 'build', 'wait']) {
      assert.equal(e.check(after, [...steps, { kind }]).done, false)
    }
    for (const change of [
      (f) => f.day++,
      (f) => (f.fields[0].wide = true),
      (f) => (f.fields[0].turbo = true),
      (f) => f.fields[0].rows.pop(),
      (f) => f.fields[0].rows.at(-1).fertility++,
      (f) => (f.sold.wheat = 1),
      (f) => (f.fields[0].rows[0].progress = { sections: [1] }),
    ]) {
      const changed = structuredClone(after)
      change(changed)
      const before = structuredClone(changed)
      const result = e.check(changed)
      assert.equal(result.done, false)
      checkCopy(result)
      assert.deepEqual(changed, before)
    }
    const waited = await runOnce(e, e.solution.python + '\nfarm.sleep(1)', 'python', plan)
    assert.equal(waited.passed, false)
  }
})

test('fixed loops, fixed time budgets and fixed yield thresholds fail hidden checks', async () => {
  for (const concept of ['loops', 'while', 'sorting']) {
    const e = buildExercise(introSpec(concept))
    const code = e.solution.python
      .replace('for row in field.rows:', 'for row in field.rows[:6]:')
      .replace('farm.minutes_left >= tractor.pass_minutes + tractor.travel_minutes', 'index < 3')
      .replace('for row in rows[:2]:', 'for row in [r for r in rows if r.crates >= 4]:')
    const visible = await runOnce(e, code, 'python', plan)
    assert.ok(visible.passed)
    let active = false
    let calls = 0
    const result = await grade(
      e,
      code,
      'python',
      async (request) => {
        assert.equal(active, false)
        assert.equal(request.fromGarage, false)
        assert.equal(request.fieldId, 0)
        calls++
        active = true
        const result = await plan(request)
        active = false
        return result
      },
      visible,
    )
    assert.equal(calls, e.hidden.length)
    assert.equal(result.verdict, 'shortcut')
    assert.ok(evidenceOf(result))
  }
})

function record(concept, overrides = {}) {
  const { spec, solution } = firstAssignment(concept, 'python')
  return {
    spec,
    code: solution,
    language: 'python',
    outcome: 'solved',
    help: 0,
    runs: 1,
    attempts: [],
    evidence: '',
    gap: '',
    intent: 'start',
    source: 'builtin',
    seconds: 18,
    at: 1,
    ...overrides,
  }
}

test('latest independent solve establishes mastery, three missed repairs permit a break, then circle back', async () => {
  assert.equal(masteryOf([], 'loops'), 'new')
  const history = [record('loops')]
  assert.deepEqual(nextStep(history), { intent: 'advance', allowed: concepts.slice(1) })
  history.push(record('loops', { help: 1 }))
  assert.equal(masteryOf(history, 'loops'), 'learning')
  for (const outcome of ['shortcut', 'solved', 'skipped']) {
    assert.deepEqual(nextStep(history), { intent: 'repair', allowed: ['loops'] })
    history.push(record('loops', { intent: 'repair', outcome, help: 2 }))
  }
  assert.equal(nextStep(history).allowed[0], 'conditions')
  assert.equal(nextStep(history).intent, 'advance')
  history.push(...concepts.slice(1).map((c) => record(c, { intent: 'advance' })))
  assert.deepEqual(nextStep(history), { intent: 'advance', allowed: ['loops'] })
  history.push(record('loops', { intent: 'repair' }))
  assert.equal(nextStep(history), undefined)
  assert.equal(await adapt(history, { plan }), undefined)
  assert.deepEqual(summarize(history), {
    mastered: 6,
    total: 6,
    exercises: 11,
    independent: 7,
    recovered: 1,
    followUps: 4,
    shortcuts: 1,
    helpUsed: [7, 1, 3, 0],
    seconds: 198,
  })
})

test('validated, bounded storage preserves mastery and reports omit code and personal fields', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const key = 'acreos:learn:v1'
  const item = record('loops', {
    gap: 'private',
    code: 'private',
    evidence: 'private',
    attempts: [{ code: 'private', summary: 'private' }],
  })
  let saved = ''
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem(k) {
          assert.equal(k, key)
          return saved
        },
        setItem(k, v) {
          assert.equal(k, key)
          saved = v
        },
      },
    })
    assert.equal(saveRecords([item]), true)
    assert.deepEqual(loadRecords(), [item])
    const report = exportReport(loadRecords())
    assert.doesNotMatch(report, /private|"at"|"code"/)
    assert.equal(JSON.parse(report).summary.mastered, 1)
    saved = '{'
    assert.deepEqual(loadRecords(), [])
    saved = JSON.stringify([
      null,
      {},
      item,
      { ...item, help: 4 },
      { ...item, language: 'java' },
      { ...item, runs: -1 },
      { ...item, spec: null },
      { ...item, attempts: [null] },
      { ...item, outcome: 'other' },
    ])
    assert.deepEqual(loadRecords(), [item])
    assert.ok(saveRecords([item, ...Array.from({ length: 250 }, () => record('conditions'))]))
    assert.equal(loadRecords().length, 100)
    assert.equal(masteryOf(loadRecords(), 'loops'), 'mastered')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw Error('disabled')
      },
    })
    assert.equal(saveRecords([item]), false)
    assert.deepEqual(loadRecords(), [])
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
  }
})

const candidate = (spec, solution = buildExercise(spec).solution.python) => ({
  spec,
  solution,
  reason: 'Try a different layout.',
})
const proposal = (...candidates) => ({ gap: 'Check your row selection.', candidates })
const service = (answer, retry) => ({ ask: async () => ({ answer, retry }) })
const dry = candidate(sampleSpec)
const shortcut = sampleLearners[0].record('python')
const assisted = sampleLearners[1].record('python')
const mixed = candidate(generateSpecs('conditions', 1, 'mixed', 1)[0])

function verified(assignment, source) {
  assert.equal(assignment.source, source)
  assert.ok(assignment.proof.solution.passed)
  assert.equal(assignment.proof.hiddenPassed, assignment.proof.hiddenTotal)
  assert.ok(assignment.proof.hiddenPassed >= 2)
  assert.equal(assignment.proof.previous.passed, false)
  assert.equal(assignment.proof.previousMustFail, true)
  assert.ok(assignment.gap.length && assignment.gap.length <= limits.gap)
  assert.ok(assignment.reason.length && assignment.reason.length <= limits.reason)
}

for (const language of languages) {
  test(
    'sample learners have reproducible results and distinct verified repairs in ' + language,
    async () => {
      const [a, b] = sampleLearners.map((s) => s.record(language))
      const exercise = buildExercise(sampleSpec)
      for (const item of [a, b]) {
        assert.deepEqual(item.spec, sampleSpec)
        const result = await grade(exercise, item.code, language, plan)
        assert.equal(result.verdict, item.outcome)
        for (const { code } of item.attempts)
          assert.equal((await runOnce(exercise, code, language, plan)).passed, false)
      }
      const first = await adapt([a], { plan })
      const second = await adapt([b], { plan })
      verified(first, 'builtin')
      verified(second, 'builtin')
      assert.equal(first.spec.variant, 0)
      assert.equal(second.spec.variant, 1)
      assert.notEqual(first.gap, second.gap)
      assert.notEqual(buildExercise(first.spec).goal, buildExercise(second.spec).goal)
      assert.equal(first.fallback, '')
      assert.equal(second.fallback, '')
    },
  )
}

test('first valid proposal wins, including after a shortcut or disallowed candidate', async () => {
  for (const bad of [
    undefined,
    candidate(sampleSpec, shortcut.code),
    candidate(introSpec('loops')),
    { ...dry, spec: { ...sampleSpec, target: 99 } },
    candidate(introSpec('counters'), 'bad code'),
  ]) {
    const events = []
    const result = await adapt([record('loops')], {
      plan,
      onEvent: (event) => events.push(event.stage),
      service: service(bad ? proposal(bad, dry) : proposal(dry)),
    })
    verified(result, 'gemini')
    assert.deepEqual(result.spec, dry.spec)
    assert.deepEqual(
      events,
      bad ? ['asking', 'testing', 'rejected', 'testing'] : ['asking', 'testing'],
    )
    assert.equal(result.proof.rejected, bad ? 1 : 0)
    assert.equal(result.proof.retried, false)
  }
})

test('retries once with both failures if exercise repeats or previous code passes', async () => {
  const events = []
  const sameTask = candidate(generateSpecs('conditions', 0, 'same', 1)[0])
  let why
  const result = await adapt([assisted], {
    plan,
    onEvent: (e) => events.push(e.stage),
    service: service(proposal(dry, sameTask), async (failure) => {
      why = failure
      return proposal(mixed)
    }),
  })
  verified(result, 'gemini')
  assert.match(why, /current exercise/)
  assert.match(why, /previous script still passes/)
  assert.equal(result.proof.rejected, 2)
  assert.equal(result.proof.retried, true)
  assert.deepEqual(events, [
    'asking',
    'testing',
    'rejected',
    'testing',
    'rejected',
    'retrying',
    'testing',
  ])
})

test('failed retry and service errors use a verified built-in assignment, planner failures propagate', async () => {
  let retries = 0
  const result = await adapt([assisted], {
    plan,
    service: service(proposal(dry), async () => {
      retries++
      return proposal(dry)
    }),
  })
  verified(result, 'builtin')
  assert.ok(result.fallback)
  assert.equal(retries, 1)
  assert.equal(result.proof.retried, true)
  const failed = await adapt([assisted], {
    plan,
    service: {
      ask: async () => {
        throw Error('offline')
      },
    },
  })
  verified(failed, 'builtin')
  assert.match(failed.fallback, /offline/)
  await assert.rejects(
    adapt([assisted], {
      plan: async () => {
        throw Error('simulator unavailable')
      },
      service: service(proposal(mixed)),
    }),
    /simulator unavailable/,
  )
})

test('help verifies every field, retries on a shortcut and can retain the hints with a verified replacement solution', async () => {
  const assignment = firstAssignment('conditions', 'python')
  const e = buildExercise(assignment.spec)
  const advice = {
    question: 'Which rows?',
    hint: 'Read the sensor.',
    line: 1,
    rows: [1, 3],
    solution: shortcut.code,
  }
  const ask = (service) => getHelp(e, assignment, 'pass', '', [], { plan, service })
  const valid = { ...advice, solution: assignment.solution }
  const accepted = await ask(service(valid))
  assert.equal(accepted.solutionSource, 'gemini')
  assert.equal(accepted.fallback, '')
  let failure
  const fixed = await ask(
    service(advice, async (why) => {
      failure = why
      return valid
    }),
  )
  assert.match(failure, /Hidden field failed/)
  assert.equal(fixed.solutionSource, 'gemini')
  const fallback = await ask(service(advice, async () => advice))
  assert.ok(fallback.fallback)
  assert.equal(fallback.source, 'gemini')
  assert.equal(fallback.solutionSource, 'builtin')
  assert.equal(fallback.solution, assignment.solution)
  assert.equal(fallback.question, advice.question)
  const offline = await ask()
  assert.equal(offline.source, 'builtin')
  assert.equal(offline.solution, assignment.solution)
  assert.equal(offline.fallback, '')
})

test('requests use bounded recent history and attempts, keeping the previous simulator script intact', async () => {
  const text = 'x'.repeat(5000)
  const attempts = Array.from({ length: 6 }, (_, i) => ({ code: i + text, summary: text }))
  const item = record('loops', { code: text, evidence: text, attempts, runs: 100000, gap: text })
  const request = adaptRequest(Array(14).fill(item))
  assert.equal(request.code.length, limits.code)
  assert.equal(request.attempts.length, limits.attempts)
  assert.ok(request.attempts[0].code.startsWith('3'))
  assert.equal(request.attempts[0].summary.length, limits.summary)
  assert.equal(request.history.length, limits.history)
  assert.equal(request.history[0].gap.length, limits.gap)
  assert.ok(request.evidence.length <= limits.failure)
  assert.equal(request.runs, 10000)
  let previous
  await adapt([item], {
    plan: async (request) => {
      previous = request.code
      return plan(request)
    },
    service: service(proposal(dry)),
  })
  assert.equal(previous, text)
  let help
  await getHelp(
    buildExercise(item.spec),
    firstAssignment('loops', 'python'),
    text,
    text,
    attempts,
    {
      plan,
      service: {
        ask: async (request) => {
          help = request
          throw Error('offline')
        },
      },
    },
  )
  assert.equal(help.code.length, limits.code)
  assert.equal(help.summary.length, limits.summary)
  assert.deepEqual(help.attempts, request.attempts)
})

test('aborting interrupts verification without another plan, retry or offline fallback', async () => {
  const controller = new AbortController()
  let calls = 0
  const deps = {
    signal: controller.signal,
    plan: async (request) => {
      calls++
      controller.abort()
      return plan(request)
    },
    service: service(proposal(mixed)),
  }
  await assert.rejects(adapt([assisted], deps), { name: 'AbortError' })
  assert.equal(calls, 1)
  await assert.rejects(
    getHelp(buildExercise(sampleSpec), firstAssignment('conditions', 'python'), '', '', [], deps),
    { name: 'AbortError' },
  )
  assert.equal(calls, 1)
})

test('offline course advances in order and each assisted introduction gets a verified twist', async () => {
  const history = []
  for (const concept of concepts) {
    const next = history.length
      ? await adapt(history, { plan })
      : firstAssignment(concept, 'python')
    if (history.length) verified(next, 'builtin')
    assert.equal(next.spec.concept, concept)
    const aided = record(concept, { spec: next.spec, code: next.solution, help: 1 })
    const repair = await adapt([...history, aided], { plan })
    verified(repair, 'builtin')
    assert.equal(repair.spec.concept, concept)
    assert.equal(repair.spec.variant, 1)
    history.push(
      aided,
      record(concept, { intent: 'repair', spec: repair.spec, code: repair.solution }),
    )
  }
  assert.equal(await adapt(history, { plan }), undefined)
  assert.equal(summarize(history).recovered, 6)
})

test('offline proof discloses a previous pass when one solution covers both while variants', async () => {
  const spec = generateSpecs('while', 1, 'universal', 1)[0]
  const code = buildExercise(spec).solution.python
  const next = await adapt([record('while', { spec, code, help: 3 })], { plan })
  assert.equal(next.proof.previous.passed, true)
  assert.equal(next.proof.previousMustFail, false)
  assert.equal(next.proof.hiddenPassed, next.proof.hiddenTotal)
  assert.notDeepEqual(next.spec, spec)
})

test('a time check may keep a small margin but must refuse a pass one minute short', async () => {
  const e = buildExercise(introSpec('while'))
  for (const [check, verdict] of [
    ['> 44', 'solved'],
    ['>= 50', 'solved'],
    ['>= 43', 'shortcut'],
    ['>= 36', 'failed'],
  ]) {
    const code = e.solution.python.replace(
      '>= tractor.pass_minutes + tractor.travel_minutes',
      check,
    )
    const result = await grade(e, code, 'python', plan)
    assert.equal(result.verdict, verdict, check)
  }
})

test('Gemini keeps a design when no field of the concept can defeat the previous script', async () => {
  const spec = generateSpecs('while', 1, 'universal', 1)[0]
  const code = buildExercise(spec).solution.python
  const other = generateSpecs('while', 1, 'another', 1)[0]
  const next = await adapt([record('while', { spec, code, help: 3 })], {
    plan,
    service: service(proposal(candidate(other))),
  })
  assert.equal(next.source, 'gemini')
  assert.equal(next.proof.previous.passed, true)
  assert.equal(next.proof.previousMustFail, false)
})
