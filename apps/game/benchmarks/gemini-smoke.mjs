// Opt-in live check. Sends the two /debug starters to Gemini, which may be billed.
// Run with: GEMINI_API_KEY=... node apps/game/benchmarks/gemini-smoke.mjs
// or: node --env-file=apps/game/.env.local apps/game/benchmarks/gemini-smoke.mjs
// Honors GEMINI_MODEL and GEMINI_THINKING_LEVEL like the server does.
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { coachDemoProgress, starters } from '../src/game/coachDemo.ts'
import { coachReport } from '../src/game/coachReport.ts'
import { getAdvice } from '../src/game/gemini.server.ts'
import { defaultModel, thinkingLevel } from '../src/game/geminiTransport.server.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
if (!key) {
  console.error('Set GEMINI_API_KEY to send two live diagnoses to Gemini.')
  process.exit(2)
}
const model = process.env.GEMINI_MODEL || defaultModel
const thinking = process.env.GEMINI_THINKING_LEVEL

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

// Same options as a manual run on /debug.
function run(farm, language, code) {
  try {
    const steps = compilePlan(runners, code, farm, {
      language,
      fieldId: 0,
      programs: [],
      fromGarage: true,
    })
    return {
      farm: timeline(farm, steps).at(-1)?.step.state ?? farm,
      error: steps.find((step) => step.error)?.message ?? '',
      logs: steps.map((step) => ({ text: step.message })),
    }
  } catch (error) {
    return { farm, error: error instanceof Error ? error.message : String(error), logs: [] }
  }
}

console.log(`Model ${model}, thinking ${thinkingLevel(model, thinking) ?? 'model default'}`)
let failures = 0
for (const language of ['python', 'typescript']) {
  const code = starters[language]
  const first = run(coachDemoProgress().farm, language, code)
  const report = coachReport(first.farm, first.farm.fields[0], first.error, first.logs)
  let entry
  try {
    const lesson = await getAdvice({ language, code, image: '', report }, key, model, fetch, {
      thinking,
      log: (logged) => (entry = logged),
    })
    const second = run(first.farm, language, lesson.code)
    const crates = second.farm.stock.wheat
    const works = !second.error && crates >= 6
    if (!works) failures++
    const { thinking: thought, output } = entry.tokens ?? {}
    console.log(
      `${language}: ${entry.latencyMs} ms, fix ${works ? 'works' : 'fails'} ` +
        `(${first.farm.stock.wheat} -> ${crates} of 6 crates), ` +
        `tokens ${thought ?? '?'} thinking / ${output ?? '?'} output`,
    )
    if (!works) console.log(`  ${second.error || 'The fix left wheat standing.'}\n${lesson.code}`)
  } catch (error) {
    failures++
    const detail = entry
      ? `${entry.latencyMs} ms, ${entry.reason} (HTTP ${entry.status ?? 'none'}` +
        `${entry.providerStatus ? ' ' + entry.providerStatus : ''}` +
        `${entry.finishReason ? ', ' + entry.finishReason : ''}` +
        `${entry.blockReason ? ', blocked ' + entry.blockReason : ''})`
      : String(error)
    console.log(`${language}: request failed, ${detail}`)
  }
}
process.exit(failures ? 1 : 0)
