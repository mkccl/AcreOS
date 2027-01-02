import { createFileRoute } from '@tanstack/react-router'
import { learnRequest } from '@/server/learn.server'

export const Route = createFileRoute('/api/learn')({
  server: {
    handlers: {
      GET: ({ request }) => learnRequest(request),
      PUT: ({ request }) => learnRequest(request),
      POST: ({ request }) => learnRequest(request),
    },
  },
})
