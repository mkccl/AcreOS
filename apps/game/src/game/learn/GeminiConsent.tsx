import { useRef, useState } from 'react'
import { PixelButton } from '@/components/ui/pixel-button'
import { Star } from '../CoachPanel'
import { plural } from './parts'
import type { Gemini } from './useGemini'

/** Asks for the age confirmation once. Nothing is sent before the learner agrees. */
export function GeminiConsent({ gemini, onDone }: { gemini: Gemini; onDone?: () => void }) {
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)
  const { access } = gemini
  if (!access) return null
  const ready = access.confirmed || checked

  async function accept() {
    if (busy || !ready) return
    setBusy(true)
    setError('')
    try {
      await gemini.accept()
      onDone?.()
    } catch (e) {
      if (mounted.current) setError((e as Error).message || 'Gemini is unavailable.')
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  return (
    <section
      className="geminiConsent"
      aria-labelledby="gemini-consent"
      ref={(node) => {
        mounted.current = !!node
      }}
    >
      <h2 id="gemini-consent">
        <Star /> Let Gemini design your exercises?
      </h2>
      <p>
        AcreOS sends your course scripts, failed attempts and results to Google Gemini. Gemini names
        the gap and writes your help and your next exercise. No account needed.
      </p>
      {!access.confirmed && (
        <label>
          <input
            type="checkbox"
            checked={checked}
            disabled={busy}
            onChange={(event) => setChecked(event.target.checked)}
          />
          I am at least 18 years old.
        </label>
      )}
      <div className="consentActions">
        <PixelButton disabled={!ready || busy} onClick={() => void accept()}>
          {busy ? 'Starting…' : 'Use Gemini'}
        </PixelButton>
        <button
          className="textLink"
          disabled={busy}
          onClick={() => {
            gemini.decline()
            onDone?.()
          }}
        >
          Continue without Gemini
        </button>
      </div>
      {error && (
        <p role="alert" className="learnError">
          {error}
        </p>
      )}
    </section>
  )
}

/** One line on who designs the exercises right now. */
export function GeminiStatus({ gemini, onChange }: { gemini: Gemini; onChange: () => void }) {
  const { access, service } = gemini
  if (access === undefined) return null
  return (
    <p className="geminiStatus">
      {service && access ? (
        <>
          <Star />
          <span>
            Gemini designs your exercises. {plural(access.left, 'request')} left today.{' '}
            <button className="textLink" onClick={gemini.decline}>
              Turn off
            </button>
          </span>
        </>
      ) : !access ? (
        <span>Live Gemini is off. The built-in designer picks your exercises.</span>
      ) : access.left <= 0 ? (
        <span>No Gemini requests are left today. The built-in designer picks your exercises.</span>
      ) : (
        <span>
          The built-in designer picks your exercises.{' '}
          <button className="textLink" onClick={onChange}>
            Use Gemini
          </button>
        </span>
      )}
    </p>
  )
}
