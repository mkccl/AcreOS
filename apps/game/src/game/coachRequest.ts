import {
  coachContext,
  coachRole,
  coachView,
  historyFor,
  type CalledTarget,
  type CoachLibrary,
} from './coachFiles.ts'
import { coachReport } from './coachReport.ts'
import type { Farm, Field } from './farm.ts'
import type { Context } from './gemini.server.ts'
import type { Language } from './language.ts'
import { localLesson } from './lesson.ts'
import type { RunHistory } from './runHistory.ts'

type Snapshot = {
  farm: Farm
  field: Field
  fieldId: number
  logs: { text: string; tone?: string }[]
  lastRun?: () => RunHistory | undefined
}

export function coachHint(
  sim: Pick<Snapshot, 'farm' | 'fieldId'>,
  code: string,
  language: Language,
  error: string,
  teach: boolean,
  library?: CoachLibrary,
) {
  if (!library) return localLesson(sim.farm, sim.fieldId, language, code, error, teach)
  const program = library.programs.find((p) => p.name === library.file)
  const role = coachRole(sim.farm, program, library.machineId)
  const { harvester } = coachView(sim.farm, sim.fieldId, library.machineId)
  // The same suggestion as the objective, which ownCodeLesson recognizes.
  return localLesson(sim.farm, sim.fieldId, language, code, error, teach, role, harvester)
}

// Without a library the request keeps its original shape, as on /debug.
export function diagnosis(
  sim: Snapshot,
  code: string,
  language: Language,
  error: string,
  image: string,
  library?: CoachLibrary,
): { request: Context; targets: CalledTarget[] } {
  const run = historyFor(sim.lastRun?.(), library)
  if (!library)
    return {
      request: {
        language,
        code,
        image,
        report: coachReport(sim.farm, sim.field, error, sim.logs, { run, code }),
      },
      targets: [],
    }
  const { context, targets } = coachContext(
    sim.farm,
    sim.fieldId,
    code,
    language,
    library,
    error,
    run,
  )
  const { farm, field } = coachView(sim.farm, sim.fieldId, library.machineId)
  const report = coachReport(farm, field, error, sim.logs, {
    run,
    code,
    plans: context.role === 'farm' ? library.programs : undefined,
  })
  return { request: { language, code, image, report, context }, targets }
}
