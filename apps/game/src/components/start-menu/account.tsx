import { GoogleLogin, GoogleOAuthProvider, googleLogout } from '@react-oauth/google'
import { ChevronRight, CloudCheck, CloudUpload, LogOut, Monitor } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { PixelButton } from '@/components/ui/pixel-button'
import { accountChannel, guest, type AccountState, type Player } from '@/lib/account'
import { FarmStore, loadAccount, signIn, signOut } from '@/lib/farmStore'
import { readMenuSaves, slotLabel, type Farm } from '@/lib/saves'

// The title screen mounts again on leaving a farm. Always check the session
// before showing a slot from an earlier visit or another tab.
export function useAccount() {
  const [account, setAccount] = useState<AccountState>()
  const [failed, setFailed] = useState(false)
  const [changing, setChanging] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const currentAttempt = useRef(0)
  const pending = useRef<Promise<AccountState> | null>(null)
  const channel = useRef<BroadcastChannel | null>(null)
  const store = useMemo(() => new FarmStore(account), [account])

  function refresh() {
    pending.current = null
    setAccount(undefined)
    setFailed(false)
    setChanging(false)
    setAttempt(++currentAttempt.current)
  }

  useEffect(() => {
    let active = true
    // Strict Mode can mount this effect twice. Share the challenge request so
    // the browser cookie always matches the nonce handed to Google.
    const request = (pending.current ??= loadAccount())
    request.then(
      (next) => {
        if (!active) return
        pending.current = null
        setAccount(next)
      },
      () => {
        if (!active) return
        pending.current = null
        setFailed(true)
        setAccount(guest)
      },
    )
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel(accountChannel)
      channel.current.onmessage = refresh
    }
    function onShow(event: PageTransitionEvent) {
      if (event.persisted) refresh()
    }
    window.addEventListener('pageshow', onShow)
    return () => {
      active = false
      channel.current?.close()
      channel.current = null
      window.removeEventListener('pageshow', onShow)
    }
  }, [attempt])

  function changed(next?: AccountState) {
    // Another tab can sign out while this tab is still downloading the login response.
    if (attempt !== currentAttempt.current) return
    channel.current?.postMessage('changed')
    if (next) {
      setChanging(false)
      setAccount(next)
    } else refresh()
  }

  return { account, store, initial: attempt === 0, failed, refresh, changed, changing, setChanging }
}

export function AccountBadge({
  auth,
  onOpen,
}: {
  auth: ReturnType<typeof useAccount>
  onOpen: () => void
}) {
  const player = auth.store.player
  if (!player) return <AccountLogin auth={auth} />

  return (
    <PixelButton className="account-badge account-open" onClick={onOpen}>
      <CloudCheck aria-hidden="true" />
      <span>
        Cloud saves
        <small>{player.email}</small>
      </span>
      <ChevronRight aria-hidden="true" />
    </PixelButton>
  )
}

function AccountLogin({ auth }: { auth: ReturnType<typeof useAccount> }) {
  const { account, failed, refresh, changed, changing, setChanging } = auth
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  async function login(credential?: string) {
    if (!credential || changing) return
    setChanging(true)
    try {
      changed(await signIn(credential))
    } catch {
      setChanging(false)
      setError('Sign-in failed. Check your connection and allow cookies, then try again.')
    }
  }

  if (!account || account.player || (!account.google && !failed)) return null

  return (
    <div className="account-badge account-login">
      {error || failed ? (
        <>
          <p role="alert">{error || 'Account unavailable. Playing with browser saves.'}</p>
          <PixelButton onClick={refresh}>Retry sign-in</PixelButton>
        </>
      ) : (
        account.google && (
          <>
            <p>{changing ? 'Signing in…' : 'Sign in to save across devices'}</p>
            {!ready && <span role="status">Loading Google…</span>}
            <div inert={changing}>
              <GoogleOAuthProvider
                clientId={account.google.clientId}
                onScriptLoadSuccess={() => setReady(true)}
                onScriptLoadError={() =>
                  setError('Google couldn’t load. You can still play in this browser.')
                }
              >
                <GoogleLogin
                  type="standard"
                  logo_alignment="left"
                  width={204}
                  nonce={account.google.nonce}
                  onSuccess={({ credential }) => void login(credential)}
                  onError={() => setError('Google sign-in failed. Please try again.')}
                />
              </GoogleOAuthProvider>
            </div>
          </>
        )
      )}
    </div>
  )
}

export function NewGameOptions({
  auth,
  canCreate,
  unavailable,
  playOffline,
}: {
  auth: ReturnType<typeof useAccount>
  canCreate: boolean
  unavailable: boolean
  playOffline: () => void
}) {
  return (
    <>
      <AccountLogin auth={auth} />
      <PixelButton
        className="offline-choice"
        disabled={!canCreate}
        aria-labelledby="offline-label"
        aria-describedby="offline-info"
        onClick={playOffline}
      >
        <Monitor size={22} aria-hidden="true" />
        <span>
          <span id="offline-label">Play offline</span>
          <small id="offline-info">
            {canCreate
              ? 'Your farm and scripts are saved only in this browser. Clearing site data deletes them.'
              : unavailable
                ? 'No browser slots are available. Check your browser storage settings.'
                : 'All browser slots are full. Free a slot in Load Game to play offline.'}
          </small>
        </span>
      </PixelButton>
    </>
  )
}

export function AccountPanel({
  player,
  full,
  onCopy,
  auth,
}: {
  player: Player
  full: boolean
  onCopy: (farm: Farm) => void
  auth: ReturnType<typeof useAccount>
}) {
  const { changing, setChanging, changed } = auth
  const [error, setError] = useState('')
  const local = readMenuSaves().entries

  async function logout() {
    setChanging(true)
    try {
      await signOut(player)
      googleLogout()
      changed()
    } catch {
      setChanging(false)
      setError('Couldn’t sign out. Check your connection and try again.')
    }
  }

  return (
    <>
      <p>
        Signed in as <strong>{player.email}</strong>. Your three farm slots, drafts and scripts are
        saved on AcreOS.
      </p>
      <PixelButton disabled={changing} onClick={logout}>
        <LogOut size={18} /> {changing ? 'Signing out…' : 'Sign out'}
      </PixelButton>
      {error && <p role="alert">{error}</p>}
      <span className="pixel-label">Browser saves</span>
      {local.some(({ farm }) => farm && farm !== 'unavailable') ? (
        <>
          <p>
            {full
              ? 'Free a cloud slot to copy a farm from this browser.'
              : 'Review a farm and copy it to an empty cloud slot. The original stays in this browser.'}
          </p>
          {local.map(
            ({ slot, farm }) =>
              farm &&
              farm !== 'unavailable' && (
                <PixelButton key={slot} disabled={changing || full} onClick={() => onCopy(farm)}>
                  <CloudUpload size={20} /> Copy {farm.name} · {slotLabel(slot)}
                </PixelButton>
              ),
          )}
        </>
      ) : (
        <p>No browser saves available to copy.</p>
      )}
    </>
  )
}
