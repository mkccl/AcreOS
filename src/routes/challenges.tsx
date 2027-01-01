import { createFileRoute } from '@tanstack/react-router'
import { Challenges } from '@/game/challenges/Challenges'

export const Route = createFileRoute('/challenges')({
  head: () => ({ meta: [{ title: 'Challenges · AcreOS' }] }),
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search.id === 'string' ? { id: search.id } : {},
  component: ChallengePage,
})

function ChallengePage() {
  return <Challenges id={Route.useSearch().id} />
}
