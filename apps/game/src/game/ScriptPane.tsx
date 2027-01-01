import { lazy, Suspense, useCallback, useState, useEffect, useRef, type ReactNode } from 'react'
import {
  Check,
  ChevronDown,
  ChevronsRight,
  Code2,
  Link2,
  LoaderCircle,
  Pause,
  Play,
  ScanEye,
  Search,
  Square,
  StepForward,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ApiReference } from './ApiReference'
import { copySnippet } from './apiSearch'
import type { EditorHandle } from './Editor'
import { isLanguage, languages, type Language } from './language'
import { buildScriptShareUrl } from './scriptShare'
import { ManualCopyUrlDialog } from './SharedScriptDialog'
import type { useSimulation } from './useSimulation'

const Editor = lazy(() => import('./Editor'))
type Simulation = ReturnType<typeof useSimulation>

export function useRunKeys(blocked: boolean, run: () => void, leaveFullView: () => void) {
  const controls = useRef({ blocked, run, leaveFullView })
  controls.current = { blocked, run, leaveFullView }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || controls.current.blocked) return
      if (document.querySelector('dialog[open]')) return
      if (event.key === 'Escape') controls.current.leaveFullView()
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        if (!event.repeat) controls.current.run()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
}

export function ScriptIcon({ language }: { language: Language }) {
  if (language === 'typescript')
    return (
      <span aria-hidden="true" className="tsIcon">
        TS
      </span>
    )
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#66b7ee"
        d="M12 1C6 1 6 3 6 5v2h6v1H4C0 8 0 16 4 16h1v-2c0-2 2-3 4-3h6c2 0 3-1 3-3V5c0-3-1-4-6-4"
      />
      <path
        fill="#ffd45c"
        d="M12 23c6 0 6-2 6-4v-2h-6v-1h8c4 0 4-8 0-8h-1v2c0 2-2 3-4 3H9c-2 0-3 1-3 3v3c0 3 1 4 6 4"
      />
      <g fill="#222">
        <circle cx="9" cy="4" r="1" />
        <circle cx="15" cy="20" r="1" />
      </g>
    </svg>
  )
}

export function ScriptPane({
  sim,
  language,
  code,
  change,
  onReady,
  reference,
  setReference,
  switchLanguage,
  filename,
  fileBar,
  helpers,
  share,
  tokenBudget,
  children,
}: {
  sim: Simulation
  language: Language
  code: string
  change: (value: string) => void
  onReady: () => void
  reference: boolean
  setReference: (show: boolean) => void
  switchLanguage: (next: Language) => void
  filename?: string
  fileBar?: ReactNode
  helpers?: string[]
  share?: {
    name?: string
    baseUrl?: string
    onStatus?: (text: string, error?: boolean) => void
  }
  tokenBudget?: { used: number; limit: number }
  children: ReactNode
}) {
  const file = filename ?? languages[language].file
  const debug = sim.snapshot
  useEffect(() => {
    if (debug) setReference(false)
  }, [debug])
  const editorLocked = sim.running && !sim.automatic
  const [searchOpen, setSearchOpen] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [manualUrl, setManualUrl] = useState<string | null>(null)
  const copyTimer = useRef<number | undefined>(undefined)
  const editorRef = useRef<EditorHandle>(null)
  const pendingSearch = useRef(false)
  useEffect(() => {
    if (!reference && pendingSearch.current) {
      pendingSearch.current = false
      editorRef.current?.openSearch()
    }
  }, [reference])
  useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  async function copyShareLink() {
    if (!share || !code.trim()) return
    try {
      const base = share.baseUrl ?? window.location.origin + window.location.pathname
      const url = await buildScriptShareUrl(base, { code, language, name: share.name })
      const method = await copySnippet(url)
      if (method === 'manual') {
        setManualUrl(url)
        share.onStatus?.('Clipboard unavailable. Copy the script link from the dialog.')
      } else {
        setCopiedLink(true)
        window.clearTimeout(copyTimer.current)
        copyTimer.current = window.setTimeout(() => setCopiedLink(false), 2000)
        share.onStatus?.('Script link copied. Opening it shows the code for review before running.')
      }
    } catch (error) {
      share.onStatus?.((error as Error).message, true)
    }
  }

  return (
    <>
      <nav className="tabs">
        <button aria-pressed={!reference} onClick={() => setReference(false)}>
          <ScriptIcon language={language} />
          {fileBar ? languages[language].name : file}
        </button>
        <button aria-pressed={reference} onClick={() => setReference(true)}>
          <Code2 />
          API
        </button>
        {!fileBar && (
          <select
            className="language"
            aria-label="Script language"
            title="Switch language · each draft is kept separately"
            value={language}
            disabled={editorLocked}
            onChange={(event) => {
              const next = event.target.value
              if (isLanguage(next)) switchLanguage(next)
            }}
          >
            {Object.entries(languages).map(([id, option]) => (
              <option key={id} value={id}>
                {option.name}
              </option>
            ))}
          </select>
        )}
        <div className="spacer" />
        {tokenBudget && (
          <span
            className="tokenBudget"
            data-over={tokenBudget.used > tokenBudget.limit}
            title="Compact code rule · tokens including helpers (comments and spacing are free)"
          >
            {tokenBudget.used}/{tokenBudget.limit}
          </span>
        )}
        <button
          title="Find and replace (Ctrl/⌘F)"
          aria-label={editorLocked ? 'Find in script' : 'Find and replace'}
          aria-pressed={!reference && searchOpen}
          disabled={!sim.ready}
          className="icon"
          onClick={() => {
            if (reference) {
              pendingSearch.current = true
              setReference(false)
            } else {
              editorRef.current?.toggleSearch()
            }
          }}
        >
          <Search />
        </button>
        {share && (
          <button
            type="button"
            className="icon"
            title={copiedLink ? 'Script link copied' : 'Copy shareable script link'}
            aria-label={copiedLink ? 'Script link copied' : 'Copy shareable script link'}
            disabled={!sim.ready || !code.trim()}
            onClick={() => void copyShareLink()}
          >
            {copiedLink ? <Check /> : <Link2 />}
          </button>
        )}
        {children}
      </nav>
      <ManualCopyUrlDialog url={manualUrl} onClose={() => setManualUrl(null)} />
      <div className="editArea">
        <div className="editorShell" hidden={reference}>
          {fileBar}
          <Suspense fallback={null}>
            <Editor
              key={filename ?? ''}
              filename={filename}
              helpers={helpers}
              ref={editorRef}
              language={language}
              code={code}
              breakpoints={sim.breakpoints}
              change={(value) => {
                sim.setLine(0)
                change(value)
              }}
              locked={editorLocked}
              line={sim.line}
              onReady={onReady}
              onSearchOpenChange={setSearchOpen}
            />
          </Suspense>
          {debug && (
            <section className="debugPanel" aria-label="Debugger" tabIndex={0}>
              <header aria-live="polite">
                <strong>
                  {sim.running ? 'Paused' : 'Error'} · {debug.script ?? file} · Line {debug.line}
                </strong>
                <span>{debug.fn ? debug.fn + '()' : 'Top level'}</span>
                {!sim.running && (
                  <button aria-label="Dismiss debugger" onClick={() => sim.setLine(0)}>
                    ×
                  </button>
                )}
              </header>
              {debug.script && <pre className="executing">{debug.text}</pre>}
              {debug.variables.length ? (
                <dl>
                  {debug.variables.map(([key, value]) => (
                    <div key={key}>
                      <dt>{key}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <small>No variables yet</small>
              )}
            </section>
          )}
        </div>
        {reference && <ApiReference language={language} />}
      </div>
    </>
  )
}

export function runLabel(mode: Simulation['mode']) {
  return mode === 'paused'
    ? 'Resume'
    : mode === 'running'
      ? 'Pause'
      : mode === 'loading'
        ? 'Starting…'
        : 'Run script'
}

export function RunBar({
  sim,
  previewing,
  canStep = true,
  run,
  preview,
}: {
  sim: Simulation
  previewing: boolean
  canStep?: boolean
  run: () => void
  preview: () => void
}) {
  const { mode, speed, running, ready, stepping } = sim
  const action = sim.snapshot && running ? 'Continue' : runLabel(mode)
  const bar = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(false)
  // Step and Stop go away on completion. Only replace focus when one of
  // those buttons actually owned it, never while the player is editing.
  const playbackControl = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return
    return () => {
      if (document.activeElement !== button) return
      queueMicrotask(() => {
        if (document.activeElement === document.body)
          bar.current?.querySelector<HTMLButtonElement>('.run')?.focus({ preventScroll: true })
      })
    }
  }, [])
  useEffect(() => {
    // The preview trigger disappears on Play, leaving the browser no focus
    // target. Wait for the native dialog to close and respect other controls.
    if (wasOpen.current && !previewing) {
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return
        bar.current
          ?.querySelector<HTMLButtonElement>(running ? '.run' : '.inspectScript')
          ?.focus({ preventScroll: true })
      })
    }
    wasOpen.current = previewing
  }, [previewing, running])
  return (
    <div className="runbar" ref={bar}>
      <Button
        className="run"
        disabled={!ready || mode === 'loading'}
        focusableWhenDisabled
        onClick={run}
      >
        {mode === 'loading' ? (
          <LoaderCircle className="spin" />
        ) : mode === 'running' ? (
          <Pause fill="currentColor" />
        ) : (
          <Play fill="currentColor" />
        )}
        {action}
        {!running && (
          <kbd suppressHydrationWarning>
            {typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} ↵
          </kbd>
        )}
      </Button>
      {!running || previewing ? (
        <button
          className="square inspectScript"
          aria-label="Preview script"
          title="Preview without changing the farm"
          disabled={!ready || running}
          onClick={preview}
        >
          <ScanEye />
          Preview
        </button>
      ) : (
        <>
          {(mode === 'paused' || stepping) && canStep && (
            <button
              ref={playbackControl}
              className="square inspectScript"
              aria-label={sim.snapshot ? 'Step to next line' : 'Run one step'}
              aria-disabled={stepping}
              title={
                sim.snapshot
                  ? 'Step to next line, including calculations'
                  : 'Step to next tractor action'
              }
              onClick={sim.step}
            >
              <StepForward />
              {sim.snapshot ? 'Line' : 'Step'}
            </button>
          )}
          <button
            ref={playbackControl}
            className="square"
            aria-label="Stop script"
            title="Stop script"
            onClick={() => sim.stop()}
          >
            <Square fill="currentColor" />
          </button>
        </>
      )}
      <div className="speed">
        <ChevronsRight size={17} />
        {speed}×<ChevronDown size={13} />
        <select
          aria-label="Simulation speed"
          value={speed}
          onChange={(e) => sim.changeSpeed(Number(e.target.value))}
        >
          {[1, 2, 5, 10].map((s) => (
            <option key={s} value={s}>
              {s}× speed
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
