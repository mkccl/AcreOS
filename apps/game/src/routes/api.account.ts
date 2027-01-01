import { createFileRoute } from '@tanstack/react-router'
import { accountRequest } from '@/server/accounts.server'

export const Route = createFileRoute('/api/account')({
  server: {
    handlers: {
      GET: ({ request }) => accountRequest(request),
      POST: ({ request }) => accountRequest(request),
      PATCH: ({ request }) => accountRequest(request),
      PUT: ({ request }) => accountRequest(request),
      DELETE: ({ request }) => accountRequest(request),
    },
  },
})
