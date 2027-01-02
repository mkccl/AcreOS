import type { Farm, Program, Step } from '../farm.ts'
import type { Language } from '../language.ts'
import { sections } from './sections.ts'
import { water } from './water.ts'
import { quota } from './quota.ts'
import { helper } from './helper.ts'
import { filter } from './filter.ts'
import { priority } from './priority.ts'
import { limits } from './limits.ts'
import { harvest } from './harvest.ts'
import { perishables } from './perishables.ts'
import { deadline } from './deadline.ts'
import { care } from './care.ts'
import { fleet } from './fleet.ts'

export type Result = { done: boolean; progress: string; feedback: string }
export type Lesson = {
  id: string
  topic: string
  title: string
  goal: string
  note?: string
  // The solution harvests crops.
  harvests?: boolean
  start: () => Farm
  programs?: Record<Language, Program[]>
  starter: Record<Language, string>
  hints: Record<Language, readonly string[]>
  check: (farm: Farm, steps?: readonly Step[]) => Result
}

const curriculum: Lesson[] = [
  { ...sections, topic: 'Loops' },
  { ...water, topic: 'Conditions' },
  { ...quota, topic: 'Variables' },
  { ...helper, topic: 'Functions' },
  { ...filter, topic: 'Lists' },
  { ...priority, topic: 'Sorting', harvests: true },
  { ...limits, topic: 'While loops' },
  { ...harvest, topic: 'Harvest', harvests: true },
  { ...perishables, topic: 'Urgency', harvests: true },
  { ...deadline, topic: 'Deadlines', harvests: true },
  { ...care, topic: 'Field care' },
  { ...fleet, topic: 'Two fields', harvests: true },
]
export const lessons: readonly Lesson[] = curriculum.map((lesson) => ({
  ...lesson,
  start: () => ({ ...lesson.start(), tractorHarvest: true }),
}))

export const lessonIds = lessons.map((lesson) => lesson.id)

// Drafts live outside each field so switching exercises never loses an edit.
// Practice uses no farm save slot; solved IDs are hydrated separately from browser storage.
export function newSession() {
  return lessons.map(({ starter }) => ({
    drafts: { ...starter },
    solved: false,
  }))
}

export type Session = ReturnType<typeof newSession>
export function applySolved(session: Session, solved: ReadonlySet<string>): Session {
  return session.map((entry, i) =>
    entry.solved || solved.has(lessons[i].id) ? { ...entry, solved: true } : entry,
  )
}
export function nextLesson(session: Session, current: number) {
  for (let offset = 1; offset < session.length; offset++) {
    const index = (current + offset) % session.length
    if (!session[index].solved) return index
  }
}
