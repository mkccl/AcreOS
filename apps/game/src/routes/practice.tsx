import { createFileRoute } from '@tanstack/react-router'
import { Practice } from '@/game/practice/Practice'
import { pageHead, publicPageMeta } from '@/lib/seo'

export const Route = createFileRoute('/practice')({
  head: () => pageHead(publicPageMeta.practice),
  component: Practice,
})
