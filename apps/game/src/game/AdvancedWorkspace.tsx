import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X, Files, Tractor, Wheat } from 'lucide-react'
import type { Farm, Program } from './farm'
import { machines, tractorId, type Machine } from './machines'
import { languages, type Language } from './language'
import { programLanguage } from './programLibrary'
import { ScriptIcon } from './ScriptIcon'
import './advancedWorkspace.css'

type Group = { title: string; files: Program[]; machine?: Machine }

export function AdvancedWorkspace({
  children,
  programs,
  filename,
  openFile,
  farm,
  machineId,
  locked,
  language,
  switchLanguage,
}: {
  children: ReactNode
  programs: Program[]
  filename?: string
  openFile?: (name?: string, machineId?: string) => void
  farm: Farm
  machineId?: string
  locked: boolean
  language: Language
  switchLanguage: (language: Language) => void
}) {
  const files = farm.workspace ? programs : programs.filter((p) => p.role)
  const [explore, setExplore] = useState(
    () => !!openFile && !!files.length && window.innerWidth >= 1200,
  )
  const [opened, setOpened] = useState<string[]>([])
  useEffect(() => {
    if (filename) setOpened((names) => (names.includes(filename) ? names : [...names, filename]))
  }, [filename])
  const tabs = openFile ? files.filter((p) => p.name === filename || opened.includes(p.name)) : []
  const fleet = machines(farm)
  // A shared script appears under every linked machine. Opening it there picks
  // the exact unit, while both entries still edit the same saved file.
  const groups: Group[] = [
    { title: 'Farm plans', files: files.filter((p) => p.role === 'farm') },
    { title: 'Field plans', files: files.filter((p) => p.role === 'field') },
    ...fleet.map((machine) => ({
      title: machine.name,
      machine,
      files: files.filter((p) => p.machines?.includes(machine.id)),
    })),
    {
      title: 'Unlinked scripts',
      files: files.filter((p) => p.role === 'machine' && !p.machines?.length),
    },
    { title: 'Saved scripts', files: files.filter((p) => !p.role) },
  ]
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const bar = strip.current!.parentElement!
    let wide = true // Collapse on the first narrow measurement, including a saved width.
    const observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect
      if (!width) return // Hidden while viewing the API or full-screen field.
      if (wide && width < 680) setExplore(false)
      wide = width >= 680
    })
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])
  function hideOverlay() {
    if (strip.current!.parentElement!.clientWidth < 680) setExplore(false)
  }
  useEffect(() => {
    strip.current
      ?.querySelector('[aria-pressed=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [filename, language])
  return (
    <section className="codeWorkspace" aria-label="Advanced workspace">
      <div className="codeTop">
        {openFile && (
          <button
            className="fileToggle"
            title="Script explorer"
            aria-label="Script explorer"
            aria-pressed={explore}
            onClick={() => setExplore(!explore)}
          >
            <Files size={16} />
          </button>
        )}
        <div className="codeTabs" ref={strip}>
          {(['python', 'typescript'] as const).map((lang) => (
            <button
              key={lang}
              disabled={locked}
              aria-pressed={!filename && language === lang}
              onClick={() => {
                hideOverlay()
                if (filename || language !== lang) switchLanguage(lang)
              }}
            >
              <ScriptIcon language={lang} />
              {languages[lang].file}
            </button>
          ))}
          {tabs.map((tab) => {
            const dirty = tab.draft !== undefined
            return (
              <div key={tab.name} className="codeTab">
                <button
                  disabled={locked}
                  title={tab.name + (dirty ? ' · Unsaved edits' : '')}
                  aria-pressed={tab.name === filename}
                  onClick={() => {
                    hideOverlay()
                    openFile?.(tab.name)
                  }}
                >
                  <ScriptIcon language={programLanguage(tab)} />
                  <span>{tab.name}</span>
                  {dirty && <b aria-label="Unsaved edits">●</b>}
                </button>
                <button
                  aria-label={'Close ' + tab.name}
                  disabled={locked}
                  onClick={() => {
                    setOpened((names) => names.filter((name) => name !== tab.name))
                    if (tab.name === filename) openFile?.()
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            )
          })}
        </div>
      </div>
      <div className="codeBody">
        {openFile && explore && (
          <nav className="fileTree" aria-label="Scripts">
            {!files.length && <p>Save a script in Schedules to open it here.</p>}
            {groups
              .filter((group) => group.files.length)
              .map(({ title, machine, files }) => (
                <section key={machine?.id ?? title}>
                  <h3>
                    {machine?.kind === 'tractor' && <Tractor size={13} />}
                    {machine?.kind === 'harvester' && <Wheat size={13} />}
                    {title}
                  </h3>
                  {files.map((program) => {
                    const assignments = program.fields.map((id) => {
                      const field = farm.fields[id]
                      if (program.role === 'field') return field.name
                      const unit = fleet.find((m) => m.id === tractorId(field))
                      return field.name + ' · ' + unit?.name
                    })
                    return (
                      <button
                        key={program.name}
                        disabled={locked}
                        aria-pressed={
                          filename === program.name && (!machine || machine.id === machineId)
                        }
                        onClick={() => {
                          openFile(program.name, machine?.id)
                          hideOverlay()
                        }}
                      >
                        <ScriptIcon language={programLanguage(program)} />
                        <span>
                          {program.draft !== undefined && '● '}
                          {program.name}
                          {program.helper && <small>Helper</small>}
                          {program.enabled && <small>Every morning</small>}
                          {assignments.map((label) => (
                            <small key={label}>{label}</small>
                          ))}
                        </span>
                      </button>
                    )
                  })}
                </section>
              ))}
            <p>Run drafts here. Save to update plans, helpers and schedules.</p>
          </nav>
        )}
        {children}
      </div>
    </section>
  )
}
