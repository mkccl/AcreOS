import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, LoaderCircle } from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import { Ask, Inline, SourceTag } from './parts'
import type { HelpLevel, VerifiedHelp } from './types'

export type HelpState = {
  advice?: VerifiedHelp
  /** How far the learner has opened this help. */
  level: HelpLevel
  /** True once any help was used in this exercise. */
  used: boolean
  /** The script changed since this help was written. */
  stale: boolean
  /** Who is being asked right now. */
  asking?: 'gemini' | 'builtin'
  error: string
}

const rungs = [
  { title: 'Nudge', text: 'A question to think about', action: 'Ask for a nudge' },
  { title: 'Hint', text: 'What to change, and where', action: 'Show a hint' },
  { title: 'Solution', text: 'A complete script', action: 'Show the solution' },
] as const

/** Three levels of help, in place. Each level is opened by the learner. */
export function HelpLadder({
  state,
  disabled,
  recorded,
  reach,
  renew,
  skipGemini,
  use,
}: {
  state: HelpState
  disabled: boolean
  /** The result is already saved, so help costs nothing any more. */
  recorded: boolean
  reach: (level: HelpLevel) => void
  renew: () => void
  skipGemini: () => void
  use: (code: string) => void
}) {
  const { advice, level, used, stale, asking, error } = state
  const [confirming, setConfirming] = useState(false)
  const latest = useRef<HTMLLIElement>(null)
  const seen = useRef(level)
  useEffect(() => {
    if (level > seen.current && advice) latest.current?.scrollIntoView({ block: 'nearest' })
    seen.current = level
  }, [level, advice])
  const next = level < 3 ? level : undefined

  return (
    <div className="helpLadder" role="region" aria-label="Help">
      <p className="helpCost">
        {recorded
          ? 'Your result is saved. Help no longer changes it.'
          : used
            ? 'You used help, so your next exercise practices this idea again.'
            : 'Any help is saved with your result, and your next exercise practices this idea again. Solve it without help to master it.'}
      </p>
      <ol>
        {rungs.map(({ title, text, action }, i) => {
          const open = !!advice && level > i
          return (
            <li
              key={title}
              data-open={open || undefined}
              ref={open && level === i + 1 ? latest : undefined}
            >
              <span className="rung" aria-hidden="true">
                {open ? <Check size={14} /> : i + 1}
              </span>
              <div>
                <h3>
                  {title}
                  {!open && <small>{text}</small>}
                </h3>
                {open && i === 0 && (
                  <p>
                    <Inline>{advice.question}</Inline>
                  </p>
                )}
                {open && i === 1 && (
                  <>
                    <p>
                      <Inline>{advice.hint}</Inline>
                    </p>
                    {!stale && (advice.line > 0 || advice.rows.length > 0) && (
                      <p className="helpPlace">
                        {[
                          advice.line > 0 && `Line ${advice.line} is highlighted in the editor`,
                          advice.rows.length > 0 &&
                            `${advice.line > 0 ? 'row' : 'Row'}${advice.rows.length > 1 ? 's' : ''} ${advice.rows.join(', ')} on the field`,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                        .
                      </p>
                    )}
                  </>
                )}
                {open && i === 2 && (
                  <>
                    <pre tabIndex={0} aria-label="Solution script">
                      {advice.solution}
                    </pre>
                    <div className="helpRow">
                      <button
                        className="textLink"
                        disabled={disabled}
                        onClick={() => use(advice.solution)}
                      >
                        Put it in the editor <ArrowRight size={15} />
                      </button>
                      <SourceTag source={advice.solutionSource} what="solution" />
                    </div>
                  </>
                )}
                {i === next && !asking && (
                  <PixelButton
                    className="smallPixel"
                    disabled={disabled}
                    onClick={() =>
                      i === 2 && !recorded ? setConfirming(true) : reach((i + 1) as HelpLevel)
                    }
                  >
                    {action}
                  </PixelButton>
                )}
                {i === Math.max(0, level - 1) && asking && (
                  <div className="helpWait" role="status">
                    <LoaderCircle className="spin" size={16} aria-hidden="true" />
                    <span>
                      {asking === 'gemini'
                        ? 'Gemini is reading your script. The simulator tests its solution.'
                        : 'Getting help…'}
                    </span>
                    {asking === 'gemini' && (
                      <button className="textLink" onClick={skipGemini}>
                        Use built-in help
                      </button>
                    )}
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {error && (
        <p role="alert" className="learnError">
          {error}
        </p>
      )}
      {advice && !asking && (
        <div className="helpRow">
          <SourceTag source={advice.source} what="help" />
          {stale && (
            <button className="textLink" disabled={disabled} onClick={renew}>
              Update for my current script
            </button>
          )}
        </div>
      )}
      {advice?.fallback && (
        <p className="fallbackNote">Gemini wasn’t used for all of this help. {advice.fallback}</p>
      )}
      {confirming && (
        <Ask
          title="Show the solution?"
          yes="Show solution"
          no="Keep trying"
          onYes={() => {
            setConfirming(false)
            reach(3)
          }}
          onNo={() => setConfirming(false)}
        >
          <p>
            This exercise won’t count as solved on your own. You’ll get another one on the same idea
            to solve without help.
          </p>
        </Ask>
      )}
    </div>
  )
}
