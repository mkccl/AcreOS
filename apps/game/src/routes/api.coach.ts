import { createFileRoute } from '@tanstack/react-router'
import { coachRequest } from '@/server/coach.server'

export const Route = createFileRoute('/api/coach')({
  server: {
    handlers: {
      GET: ({ request }) => coachRequest(request),
      PUT: ({ request }) => coachRequest(request),
      POST: ({ request }) => coachRequest(request),
    },
  },
})
