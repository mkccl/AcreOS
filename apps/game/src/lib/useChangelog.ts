import { useEffect, useState } from 'react'

import { CHANGELOG_SEEN_KEY, markChangelogSeen, unreadChangelog } from './changelog'

// The changelog lives on the landing site. vite.config.ts sets the origin.
export const changelogUrl =
  (import.meta.env.VITE_LANDING_URL || 'https://acreos.hivedale.com') + '/changelog'

export function useUnreadChangelog() {
  const [unread, setUnread] = useState(false)
  useEffect(() => {
    const refresh = () => setUnread(unreadChangelog().size > 0)
    const sync = (event: StorageEvent) => {
      if (event.key === CHANGELOG_SEEN_KEY || event.key === null) refresh()
    }
    refresh()
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  // The landing site has its own storage, so following the link counts as reading.
  function markSeen() {
    markChangelogSeen()
    setUnread(false)
  }
  return { unread, markSeen }
}
