import { GoogleLogin, GoogleOAuthProvider } from '@react-oauth/google'
import { useEffect, useRef, useState } from 'react'
import { PixelButton } from '@/components/ui/pixel-button'
import { accountChannel } from '@/lib/account'
import { signIn } from '@/lib/farmStore'
import { coachAccess, confirmCoach, type CoachAccess } from './coach'
import { guestCodeLimit, guestPracticeScenario, guestScenario } from './guestCoach'

export function GeminiAccess({
  initial,
  localFarm,
  tooLong = false,
  practice = false,
  onReady,
  onCancel,
}: {
  initial: CoachAccess
  localFarm: boolean
  tooLong?: boolean
  practice?: boolean
  onReady: (session: string) => void
  onCancel: () => void
}) {
  const [access, setAccess] = useState(initial)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [googleReady, setGoogleReady] = useState(false)
  const [error, setError] = useState('')
  const [wantsAccount, setWantsAccount] = useState(false)
  const guest = access.player ? undefined : access.guest
  const asGuest = !!guest && guest.left > 0 && !tooLong && !wantsAccount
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
    const session = access.player?.session ?? (asGuest ? guest?.session : undefined)
    if (!session || !checked || busy) return
    setBusy(true)
    setError('')
    try {
      const scenario = practice ? guestPracticeScenario : guestScenario
      await confirmCoach(session, asGuest ? scenario : undefined)
      if (mounted.current) onReady(session)
    } catch {
      setError('Couldn’t save your confirmation. Reopen Gemini and try again.')
    } finally {
      setBusy(false)
    }
  }

  const confirmation = (
    <>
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
        {busy ? 'Starting…' : 'Diagnose with Gemini'}
      </PixelButton>
    </>
  )

  return (
    <div className="geminiAccess">
      <p>
        Gemini assistance is for players aged 18 and over. You can always use local hints without
        signing in.
      </p>
      {asGuest && !practice ? (
        <p>
          AcreOS shares your script, farm state and recent log with Google Gemini. If the suggested
          fix fails a test run, AcreOS sends the result back once for a second attempt.
        </p>
      ) : practice ? (
        <p>
          When you request a diagnosis, AcreOS shares your script, the exercise and the result of
          your last attempt, including its errors and output, with Google Gemini. If the suggested
          fix fails a test run, AcreOS sends the result back once for a second attempt.
        </p>
      ) : (
        <p>
          When you request a diagnosis, AcreOS shares your script, any saved scripts it calls, your
          machines and their script names, farm state, recent log and field image (if available)
          with Google Gemini. If the suggested fix fails a test run, AcreOS sends the error back
          once for a second attempt.
        </p>
      )}
      <p>
        <strong>
          {access.player || asGuest
            ? 'Continuing sends this run to Gemini now.'
            : 'Continuing sends this run to Gemini as soon as you have signed in and confirmed your age.'}
        </strong>
      </p>
      {localFarm && <p>This farm stays in this browser when you sign in.</p>}
      {access.player ? (
        <>
          <p>
            Signed in as <strong>{access.player.email}</strong>. We’ll remember your confirmation on
            this account.
          </p>
          {confirmation}
        </>
      ) : asGuest ? (
        <>
          <p>
            No account needed for this {practice ? 'exercise' : 'demo'}. You have {guest!.left} guest{' '}
            {guest!.left === 1 ? 'diagnosis' : 'diagnoses'} left today.
          </p>
          {confirmation}
          <button
            className="coachLink"
            disabled={busy}
            onClick={() => {
              setChecked(false)
              setError('')
              setWantsAccount(true)
            }}
          >
            Sign in with Google instead
          </button>
        </>
      ) : (
        <>
          {guest && guest.left === 0 && (
            <p>No guest diagnoses are left today. Sign in with Google to keep using Gemini.</p>
          )}
          {guest && guest.left > 0 && tooLong && (
            <p>
              Guest diagnoses cover scripts up to {guestCodeLimit.toLocaleString('en-US')}{' '}
              characters. Sign in with Google to diagnose this one.
            </p>
          )}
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
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="coachLink" onClick={onCancel}>
        Cancel
      </button>
    </div>
  )
}
