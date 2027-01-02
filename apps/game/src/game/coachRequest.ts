import {
  coachContext,
  coachRole,
  coachView,
  failedFile,
  historyFor,
  type CalledTarget,
  type CoachLibrary,
} from './coachFiles.ts'
import { coachReport } from './coachReport.ts'
import type { Farm, Field } from './farm.ts'
import type { Context } from './gemini.server.ts'
import type { Language } from './language.ts'
import { localLesson, type Lesson } from './lesson.ts'
import { currentCode } from './planRequest.ts'
import { unfinishedFile } from './prepare.ts'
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
): Lesson {
  if (!library) return localLesson(sim.farm, sim.fieldId, language, code, error, teach)
  const program = library.programs.find((p) => p.name === library.file)
  const role = coachRole(sim.farm, program, library.machineId)
  const { harvester } = coachView(sim.farm, sim.fieldId, library.machineId)
  const failed = unfinishedFile(error) && failedFile(error, library.programs, library.file)
  if (failed) {
    const file = library.programs.find((p) => p.name === failed.name)!
    const line = Number(error.match(/^Line (\d+)/)?.[1]) || 0
    return {
      note: currentCode(file).trim()
        ? `The problem is in “${failed.name}”${failed.line ? `, on line ${failed.line}` : ''}. That script cannot run yet. Open it from the console and fix it, then run this script again.`
        : `“${failed.name}” has no code yet. Open it from the console and write what it should do, or stop using it here.`,
      code: '',
      noFix: true,
      rows: [],
      line: line <= code.split('\n').length ? line : 0,
    }
  }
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
