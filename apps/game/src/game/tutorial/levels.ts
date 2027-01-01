export const levels = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  expert: 'Expert',
} as const

export type TutorialLevel = keyof typeof levels
