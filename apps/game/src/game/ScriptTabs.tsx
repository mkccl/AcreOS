import { useLayoutEffect, useRef } from 'react'
import { Globe2, ListTree, MapPin, Tractor, Wheat, X } from 'lucide-react'
import type { Program } from './farm'
import type { Machine } from './machines'
import { languages, type Language } from './language'
import { ScriptIcon } from './ScriptIcon'
import { tabKey, type ScriptTab } from './openScripts'
import { programLanguage } from './programLibrary'

export function ScriptTabs({
  tabs,
  active,
  programs,
  roster,
  draftLanguage,
  loaded,
  locked,
  select,
  close,
}: {
  tabs: ScriptTab[]
  active?: ScriptTab
  programs: Program[]
  roster: Machine[]
  draftLanguage: Language
  loaded?: Program
  locked: boolean
  select: (tab: ScriptTab) => void
  close: (tab: ScriptTab) => void
}) {
  const strip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = strip.current
    const selected = row?.querySelector<HTMLElement>('[aria-selected=true]')?.parentElement
    if (!row || !selected) return
    const left = selected.offsetLeft - (row.firstElementChild as HTMLElement).offsetWidth
    if (selected === row.firstElementChild) row.scrollLeft = 0
    else if (left < row.scrollLeft) row.scrollLeft = left
    else if (selected.offsetLeft + selected.offsetWidth > row.scrollLeft + row.clientWidth)
      row.scrollLeft = selected.offsetLeft + selected.offsetWidth - row.clientWidth
  }, [active, tabs])

  if (tabs.length < 2) return null
  return (
    <div className="scriptTabs" role="tablist" aria-label="Open scripts" ref={strip}>
      {tabs.map((tab, index) => {
        const file = tab.name ? programs.find((p) => p.name === tab.name) : loaded
        const machine = tab.machineId && roster.find((m) => m.id === tab.machineId)
        const label = file?.name ?? languages[draftLanguage].file
        const dirty = file?.draft !== undefined
        const Icon = machine
          ? machine.kind === 'tractor'
            ? Tractor
            : Wheat
          : file?.role === 'field'
            ? MapPin
            : file?.role === 'farm'
              ? ListTree
              : Globe2
        const scope = machine
          ? machine.name
          : file?.role === 'field'
            ? 'Field plan'
            : file?.role === 'farm'
              ? 'Farm plan'
              : file?.role === 'machine'
                ? 'Unlinked'
                : 'Global scripts'
        const title = label + ' · ' + scope
        const shared = machine && tabs.some((item) => item !== tab && item.name === tab.name)
        return (
          <div className="scriptTab" key={tabKey(tab.name, tab.machineId)}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === active}
              tabIndex={tab === active || (!active && !index) ? 0 : -1}
              disabled={locked}
              aria-label={title}
              title={title + (dirty ? ' · Unsaved edits' : '')}
              onClick={() => select(tab)}
              onKeyDown={(event) => {
                if (event.key === 'Delete' && tab.name) return close(tab)
                const next =
                  event.key === 'ArrowRight'
                    ? (index + 1) % tabs.length
                    : event.key === 'ArrowLeft'
                      ? (index + tabs.length - 1) % tabs.length
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? tabs.length - 1
                          : undefined
                if (next === undefined) return
                event.preventDefault()
                strip.current
                  ?.querySelectorAll<HTMLButtonElement>('[role=tab]')
                  [next]?.focus({ preventScroll: true })
                select(tabs[next])
              }}
            >
              {file?.role ? (
                <Icon size={15} />
              ) : (
                <ScriptIcon language={file ? programLanguage(file) : draftLanguage} />
              )}
              <span>
                {label}
                {shared ? ' · ' + machine.name : ''}
              </span>
              {dirty && <i aria-label="Unsaved edits" />}
            </button>
            {tab.name && (
              <button
                type="button"
                className="closeScript"
                disabled={locked}
                aria-label={'Close ' + title}
                title="Close tab and keep draft"
                onClick={() => close(tab)}
              >
                <X size={14} />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
