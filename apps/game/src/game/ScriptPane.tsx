import {
  lazy,
  Suspense,
  useCallback,
  useMemo,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from 'react'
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
import { tabKey, type ScriptTab } from './openScripts'
import type { EditorHandle, EditorViews } from './Editor'
import { isLanguage, languages, type Language } from './language'
import { buildScriptShareUrl } from './scriptShare'
import { ManualCopyUrlDialog } from './SharedScriptDialog'
import type { useSimulation } from './useSimulation'
import { ScriptIcon } from './ScriptIcon'
import './scriptTabs.css'
import { jobLinks } from './scriptCalls'
import { machines } from './machines'
import type { FleetContext } from './fleetCompletions'
import type { Program } from './farm'

const emptyPrograms: Program[] = []
const Editor = lazy(() => import('./Editor'))
type Simulation = ReturnType<typeof useSimulation>

export function useRunKeys(blocked: boolean, run: () => void, leaveFullView: () => void) {
  const controls = useRef({ blocked, run, leaveFullView })
  controls.current = { blocked, run, leaveFullView }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || controls.current.blocked) return
      if (document.querySelector('.gamePage')) return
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

export function ScriptPane({
  programs = emptyPrograms,
  filename,
  machineId,
  fileBar,
  openTabs,
  setup,
  cancelSetup,
  setupTitle,
  helpers,
  openFile,
  save,
  sim,
  language,
  code,
  change,
  onReady,
  reference,
  setReference,
  switchLanguage,
  share,
  tokenBudget,
  coachLine,
  children,
}: {
  programs?: Program[]
  filename?: string
  machineId?: string
  fileBar?: ReactNode
  openTabs?: ScriptTab[]
  setup?: ReactNode
  cancelSetup?: () => void
  setupTitle?: string
  helpers?: string[]
  openFile?: (name?: string, machineId?: string) => void
  save?: () => void
  sim: Simulation
  language: Language
  code: string
  change: (value: string) => void
  onReady: () => void
  reference: boolean
  setReference: (show: boolean) => void
  switchLanguage: (next: Language) => void
  share?: {
    name?: string
    baseUrl?: string
    onStatus?: (text: string, error?: boolean) => void
  }
  coachLine?: number
  tokenBudget?: { used: number; limit: number }
  children?: ReactNode
}) {
  const file = filename ?? languages[language].file
  const active = programs.find((p) => p.name === filename)
  const hasFilePicker = !!fileBar
  let fleet: FleetContext | undefined
  if (active?.role || hasFilePicker) {
    const units = machines(sim.farm)
    const unit =
      units.find((m) => m.id === machineId) ?? units.find((m) => active?.machines?.includes(m.id))
    fleet = {
      role: active?.role === 'machine' ? (unit?.kind ?? 'tractor') : (active?.role ?? 'global'),
      machines: units,
      field: sim.field,
      fields: sim.farm.fields,
      programs,
    }
  }
  const debug = sim.snapshot
  useEffect(() => {
    if (debug) setReference(false)
  }, [debug])
  const editorLocked = sim.running && !sim.automatic
  const canOpenJob = !!openFile && !editorLocked
  const links = useMemo(
    () => (canOpenJob ? jobLinks(code.replace(/\r\n?/g, '\n'), language, programs) : []),
    [canOpenJob, code, language, programs],
  )
  const [searchOpen, setSearchOpen] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [manualUrl, setManualUrl] = useState<string | null>(null)
  const copyTimer = useRef<number | undefined>(undefined)
  const editorRef = useRef<EditorHandle>(null)
  const [views] = useState<EditorViews>(() => new Map())
  const viewKey = tabKey(filename, machineId)
  useEffect(() => {
    if (!openTabs) return
    const keys = new Set(openTabs.map((tab) => tabKey(tab.name, tab.machineId)))
    for (const key of views.keys()) if (!keys.has(key)) views.delete(key)
  }, [openTabs, views])
  useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  async function copyShareLink() {
    if (!share || !code.trim()) return
    try {
      const base = share.baseUrl ?? window.location.origin + window.location.pathname
      const url = await buildScriptShareUrl(base, { code, language, name: share.name })
      const method = await copySnippet(url)
      if (method === 'manual') {
        setManualUrl(url)
        share.onStatus?.('Clipboard unavailable. Copy the script link manually.')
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

  if (setup)
    return (
      <>
        <nav className="tabs setupTabs">
          <strong>{setupTitle}</strong>
          <button onClick={cancelSetup} disabled={sim.running}>
            Cancel
          </button>
        </nav>
        <div className="editArea">
          <div className="editorShell">
            {fileBar}
            {setup}
          </div>
        </div>
      </>
    )
  return (
    <>
      <nav className="tabs">
        <button aria-pressed={!reference} onClick={() => setReference(false)}>
          <ScriptIcon language={language} />
          {hasFilePicker ? languages[language].name : file}
        </button>
        <button aria-expanded={reference} onClick={() => setReference(true)}>
          <Code2 />
          API
        </button>
        {!hasFilePicker && (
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
          aria-pressed={searchOpen}
          disabled={!sim.ready}
          className="icon"
          onClick={() => editorRef.current?.toggleSearch()}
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
        <div className="editorShell">
          {fileBar}
          <Suspense fallback={null}>
            <Editor
              key={viewKey}
              viewKey={viewKey}
              views={openTabs ? views : undefined}
              save={save}
              links={links}
              openFile={openFile}
              fleet={fleet}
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
              line={coachLine ?? sim.line}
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
      </div>
      {reference && (
        <ApiReference
          language={language}
          field={sim.field}
          role={fleet?.role}
          onClose={() => setReference(false)}
        />
      )}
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
  runText,
  disabled = false,
  previewing,
  canStep = true,
  run,
  preview,
}: {
  sim: Simulation
  runText?: string
  disabled?: boolean
  previewing: boolean
  canStep?: boolean
  run: () => void
  preview: () => void
}) {
  const { mode, speed, running, ready, stepping } = sim
  const action =
    sim.snapshot && running ? 'Continue' : mode === 'idle' && runText ? runText : runLabel(mode)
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
    // target. Wait for the preview to close and respect other controls.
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
        disabled={disabled || !ready || mode === 'loading'}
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
          disabled={disabled || !ready || running}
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
