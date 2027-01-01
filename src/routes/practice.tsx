import { createFileRoute } from '@tanstack/react-router'
import { Practice } from '@/game/practice/Practice'

export const Route = createFileRoute('/practice')({
  head: () => ({ meta: [{ title: 'Coding practice · AcreOS' }] }),
  component: Practice,
})
