import { createFileRoute } from '@tanstack/react-router'
import { DebugDemo } from '@/game/DebugDemo'
import { pageHead, publicPageMeta } from '@/lib/seo'

export const Route = createFileRoute('/debug')({
  head: () => pageHead(publicPageMeta.debug),
  component: DebugDemo,
})
