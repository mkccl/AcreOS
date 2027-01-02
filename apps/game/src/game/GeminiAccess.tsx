import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google'
import { useEffect, useRef, useState } from 'react'
import { PixelButton } from '@/components/ui/pixel-button'
import { accountChannel } from '@/lib/account'
import { signIn } from '@/lib/farmStore'
import { coachAccess, confirmCoach, type CoachAccess } from './coach'

export function GeminiAccess({
  initial,
  localFarm,
  onReady,
  onCancel,
}: {
  initial: CoachAccess
  localFarm: boolean
  onReady: (session: string) => void
  onCancel: () => void
}) {
  const [access, setAccess] = useState(initial)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [googleReady, setGoogleReady] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function login(credential?: string) {
    if (!mounted.current || busy || !credential) return
    setBusy(true)
    setError('')
    try {
      const { player } = await signIn(credential)
      if (!player) throw Error()
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(accountChannel)
        channel.postMessage('changed')
        channel.close()
      }
      const next = await coachAccess(player.session)
      if (!next?.player) throw Error()
      if (!mounted.current) return
      if (next.confirmed) onReady(player.session)
      else setAccess(next)
    } catch {
      setError('Couldn’t check your account. Go back and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function confirm() {
    if (!access.player || !checked || busy) return
    setBusy(true)
    setError('')
    try {
      await confirmCoach(access.player.session)
      if (mounted.current) onReady(access.player.session)
    } catch {
      setError('Couldn’t save your confirmation. Reopen Gemini and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="geminiAccess">
      <p>
        Gemini assistance is for players aged 18 and over. You can always use local hints without
        signing in.
      </p>
      <p>
        When you request a diagnosis, AcreOS shares your script, any saved scripts it calls, your
        machines and their script names, farm state, recent log and field image (if available)
        with Google Gemini.
      </p>
      {localFarm && <p>This farm stays in this browser when you sign in.</p>}
      {access.player ? (
        <>
          <p>
            Signed in as <strong>{access.player.email}</strong>. We’ll remember your confirmation on
            this account.
          </p>
          <label>
            <input
              type="checkbox"
              checked={checked}
              disabled={busy}
              onChange={(e) => setChecked(e.target.checked)}
            />
            I confirm that I am at least 18 years old.
          </label>
          <PixelButton tone="primary" disabled={!checked || busy} onClick={confirm}>
            {busy ? 'Enabling…' : 'Enable Gemini'}
          </PixelButton>
        </>
      ) : (
        <div inert={busy}>
          {!googleReady && !error && <span role="status">Loading Google…</span>}
          <GoogleOAuthProvider
            clientId={access.google.clientId}
            onScriptLoadSuccess={() => setGoogleReady(true)}
            onScriptLoadError={() =>
              setError('Google couldn’t load. You can still use local hints.')
            }
          >
            <GoogleLogin
              text="continue_with"
              nonce={access.google.nonce}
              onSuccess={({ credential }) => void login(credential)}
              onError={() => setError('Google sign-in failed. Please try again.')}
            />
          </GoogleOAuthProvider>
          {busy && <p role="status">Checking your account…</p>}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="coachLink" onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}
