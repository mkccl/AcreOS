import { useState } from 'react'
import { ArrowRight, Plus, X } from 'lucide-react'
import type { Snapshot } from './debug'
import type { Language } from './language'
import { watchValue } from './watch'

export function Debugger({
  debug,
  file,
  language,
  running,
  close,
  watches,
  setWatches,
  failed,
}: {
  debug: Snapshot & { text?: string; error?: string }
  file: string
  language: Language
  running: boolean
  close: () => void
  watches: string[]
  setWatches: (values: string[]) => void
  failed?: { name: string; open: () => void }
}) {
  const [selection, select] = useState({ debug, index: 0 })
  const frames = [debug, ...(debug.callers ?? [])]
  const index = selection.debug === debug ? selection.index : 0
  const frame = frames[index]
  const members = Object.entries(frame.members ?? {})
  const here = `Line ${debug.line} · `
  const message =
    !debug.script && debug.error?.startsWith(here) ? debug.error.slice(here.length) : debug.error
  return (
    <section className="debugPanel" aria-label="Debugger" tabIndex={0}>
      <header aria-live="polite">
        <strong>
          {running ? 'Paused' : 'Error'} · {debug.script ?? file} · Line {debug.line}
        </strong>
        {!running && (
          <button aria-label="Dismiss debugger" onClick={close}>
            <X size={15} />
          </button>
        )}
      </header>
      {!running && debug.error && (
        <div className="debugError">
          <p>{message}</p>
          {failed && (
            <button className="link" onClick={failed.open}>
              Open {failed.name}
              <ArrowRight size={15} />
            </button>
          )}
        </div>
      )}
      {debug.script && <pre className="executing">{debug.text}</pre>}
      <div className="debugColumns">
        <div>
          <h3>Call stack</h3>
          {frames.map((f, i) => (
            <button
              key={i}
              className="frame"
              aria-pressed={i === index}
              onClick={() => select({ debug, index: i })}
            >
              {f.fn ? f.fn + '()' : 'Top level'}{' '}
              <span>
                {f.script ?? file} · {f.line}
              </span>
            </button>
          ))}
        </div>
        <div>
          <h3>Variables</h3>
          {frame.variables.length ? (
            <dl>
              {frame.variables.map(([key, value]) => {
                const fields = members.filter(([name]) => name.startsWith(key + '.'))
                return (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>
                      {fields.length ? (
                        <details>
                          <summary>{value}</summary>
                          {fields.map(([name, field]) => (
                            <div key={name}>
                              {name.slice(key.length + 1)} = {field}
                            </div>
                          ))}
                        </details>
                      ) : (
                        value
                      )}
                    </dd>
                  </div>
                )
              })}
            </dl>
          ) : (
            <small>No variables yet</small>
          )}
          <h3>Watch</h3>
          <dl>
            {watches.map((expr) => (
              <div key={expr}>
                <dt>{expr}</dt>
                <dd>{watchValue(expr, frame, frame.language ?? language)}</dd>
                <button
                  aria-label={'Remove ' + expr}
                  onClick={() => setWatches(watches.filter((item) => item !== expr))}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </dl>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              const input = event.currentTarget.elements.namedItem('expression') as HTMLInputElement
              const expr = input.value.trim()
              if (expr && !watches.includes(expr)) setWatches([...watches, expr])
              input.value = ''
            }}
          >
            <input
              name="expression"
              aria-label="Watch expression"
              maxLength={120}
              placeholder="e.g. row.index + 1"
            />
            <button aria-label="Add watch">
              <Plus size={16} />
            </button>
          </form>
          <small>Use recorded values, arithmetic and comparisons. Calls are disabled.</small>
        </div>
      </div>
    </section>
  )
}
