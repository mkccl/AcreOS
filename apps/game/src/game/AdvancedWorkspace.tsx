import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X, Files, Tractor } from 'lucide-react'
import { tractorName, type Field, type Program } from './farm'
import { languages, type Language } from './language'
import { programLanguage } from './programLibrary'
import { ScriptIcon } from './ScriptIcon'
import './advancedWorkspace.css'

export function AdvancedWorkspace({
  children,
  programs,
  filename,
  openFile,
  fields,
  locked,
  language,
  switchLanguage,
}: {
  children: ReactNode
  programs: Program[]
  filename?: string
  openFile?: (name?: string) => void
  fields: Field[]
  locked: boolean
  language: Language
  switchLanguage: (language: Language) => void
}) {
  const [explore, setExplore] = useState(
    () => !!openFile && !!programs.length && window.innerWidth >= 1200,
  )
  const [opened, setOpened] = useState<string[]>([])
  useEffect(() => {
    if (filename) setOpened((names) => (names.includes(filename) ? names : [...names, filename]))
  }, [filename])
  const tabs = programs.filter((p) => p.name === filename || opened.includes(p.name))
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
            <h3>Saved scripts</h3>
            {!programs.length && <p>Save a script in Schedules to open it here.</p>}
            {programs.map((program) => {
              const assignments = fields
                .filter((f) => program.fields.includes(f.id))
                .map((f) => f.name + ' · ' + tractorName(f))
              return (
                <button
                  key={program.name}
                  disabled={locked}
                  aria-pressed={filename === program.name}
                  onClick={() => {
                    openFile(program.name)
                    hideOverlay()
                  }}
                >
                  <ScriptIcon language={programLanguage(program)} />
                  <span>
                    {program.draft !== undefined && '● '}
                    {program.name}
                    {program.helper && <small>Helper</small>}
                    {assignments.map((label) => (
                      <small key={label}>
                        <Tractor size={12} />
                        {label}
                      </small>
                    ))}
                  </span>
                </button>
              )
            })}
            <p>Run edits here. Save to update helpers and schedules.</p>
          </nav>
        )}
        {children}
      </div>
    </section>
  )
}
