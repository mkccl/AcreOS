import type { Farm, Step } from '../farm.ts'
import type { Language } from '../language.ts'
import { sections } from './sections.ts'
import { water } from './water.ts'
import { harvest } from './harvest.ts'

export type Result = { done: boolean; progress: string; feedback: string }
type Lesson = {
  id: string
  topic: string
  title: string
  goal: string
  start: () => Farm
  starter: Record<Language, string>
  hints: Record<Language, readonly string[]>
  check: (farm: Farm, steps?: readonly Step[]) => Result
}

export const lessons: readonly Lesson[] = [
  { ...sections, topic: 'Loops' },
  { ...water, topic: 'Conditions' },
  { ...harvest, topic: 'Harvest' },
]

// Drafts live outside each field so switching exercises never loses an edit.
// The session has no save slot and disappears when the player leaves practice.
export function newSession() {
  return lessons.map(({ starter }) => ({ drafts: { ...starter }, solved: false }))
}

export type Session = ReturnType<typeof newSession>
export function nextLesson(session: Session, current: number) {
  for (let offset = 1; offset < session.length; offset++) {
    const index = (current + offset) % session.length
    if (!session[index].solved) return index
  }
}
