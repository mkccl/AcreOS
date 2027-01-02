import {
  lazy,
  Suspense,
  useCallback,
  useMemo,
  useLayoutEffect,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from 'react'
import {
  Check,
  Command,
  PanelsTopLeft,
  Settings2,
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
import { buildScriptShareUrl, shareInput, type SharedScript } from './scriptShare'
import { ManualCopyUrlDialog } from './SharedScriptDialog'
import type { useSimulation } from './useSimulation'
import { ScriptIcon } from './ScriptIcon'
import './scriptTabs.css'
import './advancedWorkspace.css'
import { Debugger } from './Debugger'
import { jobLinks } from './scriptCalls'
import { machines } from './machines'
import type { FleetContext } from './fleetCompletions'
import type { Program } from './farm'

const emptyPrograms: Program[] = []
function EditorFallback({ fallback }: { fallback: () => void }) {
  useEffect(fallback, [fallback])
  return <p role="status">Opening the standard editor…</p>
}
const MonacoEditor = lazy(async () => {
  try {
    return await import('./MonacoEditor')
  } catch {
    return { default: EditorFallback }
  }
})
const Editor = lazy(() => import('./Editor'))
type Simulation = ReturnType<typeof useSimulation>

export function useRunKeys(blocked: boolean, run: () => void, leaveFullView: () => void) {
  const controls = useRef({ blocked, run, leaveFullView })
  controls.current = { blocked, run, leaveFullView }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || controls.current.blocked) return
      if (document.querySelector('.gamePage')) return
      if (event.target instanceof Element && event.target.closest('.debugPanel, .editorOptions'))
        return
      if (event.key === 'Escape') controls.current.leaveFullView()
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        if (event.target instanceof Element && event.target.closest('.monacoHost')) return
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
  run,
  preview,
  choose,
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
  failed,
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
  run: () => void
  preview: () => void
  choose?: (id: number) => void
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
  failed?: { name: string; open: () => void }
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
  const practice = !!sim.farm.tractorHarvest && !sim.farm.parking
  const [watches, setWatches] = useState<string[]>([])
  // Choose once so rotating or resizing keeps the current editor and undo history.
  const [monaco, setMonaco] = useState<boolean>()
  useLayoutEffect(
    () => setMonaco(window.innerWidth > 850 && !window.matchMedia('(pointer: coarse)').matches),
    [],
  )
  const fallback = useCallback(() => setMonaco(false), [])
  const debug = sim.snapshot
  useEffect(() => {
    if (debug) setReference(false)
  }, [debug])
  const editorLocked = sim.running && !sim.automatic
  const canOpenJob = !!openFile && !sim.running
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
  const modelKeys = useMemo(
    () =>
      (openTabs ?? []).flatMap((t) =>
        Object.keys(languages).map((l) => l + tabKey(t.name, t.machineId)),
      ),
    [openTabs],
  )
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
      const input: SharedScript = { code, language, name: share.name }
      // Only farms have a library of their own to share from.
      const shared = openFile ? shareInput(sim.farm, programs, input, active) : input
      const more = (shared.bundle?.scripts.length ?? 1) - 1
      const url = await buildScriptShareUrl(base, shared)
      const method = await copySnippet(url)
      if (method === 'manual') {
        setManualUrl(url)
        share.onStatus?.('Clipboard unavailable. Copy the script link manually.')
      } else {
        setCopiedLink(true)
        window.clearTimeout(copyTimer.current)
        copyTimer.current = window.setTimeout(() => setCopiedLink(false), 2000)
        share.onStatus?.(
          more
            ? `Script link copied with ${more} more ${more === 1 ? 'script' : 'scripts'} it needs. Opening it shows every file for review before running.`
            : 'Script link copied. Opening it shows the code for review before running.',
        )
      }
    } catch (error) {
      share.onStatus?.((error as Error).message, true)
    }
  }

  const editorProps = {
    save,
    links,
    openFile,
    fleet,
    practice,
    filename,
    helpers,
    ref: editorRef,
    language,
    code,
    breakpoints: sim.breakpoints,
    change: (value: string) => {
      sim.setLine(0)
      change(value)
    },
    locked: editorLocked,
    line: coachLine ?? sim.line,
    onReady,
    debug,
  }
  return (
    <>
      {setup ? (
        <nav className="tabs setupTabs">
          <strong>{setupTitle}</strong>
          <button onClick={cancelSetup} disabled={sim.running}>
            Cancel
          </button>
        </nav>
      ) : (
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
          {monaco && (
            <>
              <button
                className="icon"
                title="Command palette (F1)"
                aria-label="Commands"
                onClick={() => editorRef.current?.commands?.()}
              >
                <Command />
              </button>
              <button
                className="icon"
                title="Editor settings"
                aria-label="Editor settings"
                onClick={() => editorRef.current?.settings?.()}
              >
                <Settings2 />
              </button>
            </>
          )}
          <button
            className="icon"
            title={monaco ? 'Switch to CodeMirror' : 'Switch to Monaco'}
            aria-label={monaco ? 'Standard editor' : 'Advanced workspace'}
            disabled={editorLocked}
            onClick={() => {
              setSearchOpen(false)
              setReference(false)
              setMonaco(!monaco)
            }}
          >
            <PanelsTopLeft />
          </button>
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
            aria-pressed={monaco ? undefined : searchOpen}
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
      )}
      <ManualCopyUrlDialog url={manualUrl} onClose={() => setManualUrl(null)} />
      <div className="editArea">
        <div className="editorShell">
          {fileBar}
          {setup}
          <div className="scriptSurface" hidden={!!setup}>
            {monaco !== undefined && (
              <Suspense fallback={<p role="status">Loading editor…</p>}>
                {monaco ? (
                  <MonacoEditor
                    fallback={fallback}
                    tab={language + viewKey}
                    openTabs={modelKeys}
                    programs={programs}
                    fields={choose ? sim.farm.fields : undefined}
                    choose={choose}
                    run={() => {
                      if (sim.ready) run()
                    }}
                    preview={() => {
                      if (sim.ready && !sim.running) preview()
                    }}
                    showApi={() => setReference(true)}
                    {...editorProps}
                  />
                ) : (
                  <Editor
                    key={viewKey}
                    viewKey={viewKey}
                    views={openTabs ? views : undefined}
                    onSearchOpenChange={setSearchOpen}
                    {...editorProps}
                  />
                )}
              </Suspense>
            )}
          </div>
          {!setup && debug && (
            <Debugger
              debug={debug}
              file={file}
              language={language}
              running={sim.running}
              close={() => sim.setLine(0)}
              watches={watches}
              setWatches={setWatches}
              failed={failed}
            />
          )}
        </div>
      </div>
      {reference && (
        <ApiReference
          language={language}
          field={sim.field}
          role={fleet?.role}
          practice={practice}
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
