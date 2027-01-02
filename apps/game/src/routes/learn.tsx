import { createFileRoute } from '@tanstack/react-router'
import { Learn } from '@/game/learn/Learn'
import { pageHead, publicPageMeta } from '@/lib/seo'

export const Route = createFileRoute('/learn')({
  head: () => pageHead(publicPageMeta.learn),
  validateSearch: (search: Record<string, unknown>): { demo?: 'compare' } =>
    search.demo === 'compare' ? { demo: 'compare' } : {},
  component: LearnPage,
})

function LearnPage() {
  const { demo } = Route.useSearch()
  // Leaving the comparison starts the course page afresh.
  return <Learn key={demo ?? 'course'} demo={demo} />
}
