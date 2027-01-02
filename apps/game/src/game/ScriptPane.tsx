import {
  useContext,
  lazy,
  Suspense,
  useCallback,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from 'react'
import {
  PanelsTopLeft,
  Command,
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
import { ScriptIcon } from './ScriptIcon'
import { EditorMode } from './Workspace'
import { AdvancedWorkspace } from './AdvancedWorkspace'
import { programLanguage } from './programLibrary'
import { machines } from './machines'
import type { FleetContext } from './fleetCompletions'
import type { Program } from './farm'

const emptyPrograms: Program[] = []
const MonacoEditor = lazy(() =>
  import('./MonacoEditor').catch(() => ({
    default: () => (
      <p role="alert">
        Couldn’t load Monaco. Switch back to the standard editor or reload to retry.
      </p>
    ),
  })),
)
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
  helpers,
  openFile,
  choose,
  save,
  run,
  preview,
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
  helpers?: string[]
  openFile?: (name?: string, machineId?: string) => void
  choose?: (id: number) => void
  save?: () => void
  run: () => void
  preview: () => void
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
  const hasFilePicker = fileBar && (active?.role || sim.farm.workspace)
  let fleet: FleetContext | undefined
  if (active?.role) {
    const units = machines(sim.farm)
    const unit =
      units.find((m) => m.id === machineId) ?? units.find((m) => active.machines?.includes(m.id))
    fleet = {
      role: active.role === 'machine' ? (unit?.kind ?? 'tractor') : active.role,
      machines: units,
      field: sim.field,
      fields: sim.farm.fields,
      programs,
    }
  }
  const { advanced, toggle } = useContext(EditorMode)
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

  return (
    <>
      <nav className="tabs">
        <button
          className="icon workspaceToggle"
          aria-label={advanced ? 'Standard editor' : 'Advanced workspace'}
          title={advanced ? 'Standard editor' : 'Advanced workspace · Monaco'}
          aria-pressed={advanced}
          disabled={editorLocked}
          onClick={() => {
            setSearchOpen(false)
            setReference(false)
            toggle()
          }}
        >
          <PanelsTopLeft />
        </button>
        {advanced ? (
          <button
            className="paletteButton"
            title="Command palette (F1)"
            onClick={() => editorRef.current?.commands?.()}
          >
            <Command />
            Commands
          </button>
        ) : (
          <button aria-pressed={!reference} onClick={() => setReference(false)}>
            <ScriptIcon language={language} />
            {hasFilePicker ? languages[language].name : file}
          </button>
        )}
        <button aria-expanded={reference} onClick={() => setReference(true)}>
          <Code2 />
          API
        </button>
        {!advanced && !hasFilePicker && (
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
          aria-pressed={advanced ? undefined : searchOpen}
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
          {advanced ? (
            <AdvancedWorkspace
              farm={sim.farm}
              machineId={machineId}
              programs={programs}
              filename={filename}
              openFile={openFile}
              locked={editorLocked}
              language={language}
              switchLanguage={switchLanguage}
            >
              <Suspense fallback={<p role="status">Loading Monaco…</p>}>
                <MonacoEditor
                  ref={editorRef}
                  fleet={fleet}
                  tab={filename ? language + ':' + filename : language}
                  filename={filename}
                  helpers={helpers}
                  openTabs={[
                    'python',
                    'typescript',
                    ...programs.map((p) => programLanguage(p) + ':' + p.name),
                  ]}
                  programs={programs}
                  fields={choose ? sim.farm.fields : undefined}
                  choose={choose}
                  run={run}
                  preview={() => {
                    if (!sim.running) preview()
                  }}
                  save={save}
                  showApi={() => setReference(true)}
                  language={language}
                  code={code}
                  debug={debug}
                  breakpoints={sim.breakpoints}
                  change={(value) => {
                    sim.setLine(0)
                    change(value)
                  }}
                  locked={editorLocked}
                  line={coachLine ?? sim.line}
                />
              </Suspense>
            </AdvancedWorkspace>
          ) : (
            <Suspense fallback={null}>
              <Editor
                key={filename ?? ''}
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
          )}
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
  previewing,
  canStep = true,
  run,
  preview,
}: {
  sim: Simulation
  runText?: string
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
