import { GameScreen } from '@/components/ui/game-screen'
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ChevronDown, Search, X } from 'lucide-react'
import { ApiGuide } from './ApiGuide'
import { lessonsFor, searchLessons } from './apiLessons'
import {
  apiReferenceFor,
  countByKind,
  entriesForTopic,
  filterApiEntries,
  highlightMatches,
  suggestNamespaces,
  type ApiFilter,
  type ApiReferenceEntry,
  type ApiTopic,
} from './apiSearch'
import type { Field } from './farm'
import type { FleetRole } from './machineExamples'
import { isLanguage, languages, type Language } from './language'
import './apiReference.css'

const topics: Record<ApiTopic | 'all', string> = {
  all: 'All topics',
  tractor: 'Tractor',
  harvester: 'Harvester',
  fleet: 'Machines & plans',
  field: 'Fields & rows',
  crop: 'Crops & products',
  farm: 'Farm & trade',
  weather: 'Weather & events',
  scripts: 'Scripts & memory',
}

const kinds: Record<ApiFilter, string> = {
  all: 'All types',
  function: 'Functions',
  property: 'Properties',
  enum: 'Enums',
}

const scopeNames: Record<FleetRole, string> = {
  global: 'Global script',
  tractor: 'Tractor job',
  harvester: 'Harvester job',
  field: 'Field plan',
  farm: 'Farm plan',
}

const instructions: Record<FleetRole, string> = {
  global:
    'Use machines.all to list your vehicles. Call saved jobs by ID or name. Click an underlined ID in the editor to open its script.',
  tractor:
    'Drive this tractor one section at a time. Pick up and leave tools in the parking yard. Use a field plan to send a harvester or another tractor.',
  harvester:
    'Drive this harvester one section at a time, like a tractor. You can also choose ripe rows and pass them in a single list to collect them in one trip.',
  field:
    'Check the rows and weather here. Choose a machine and call a saved job by ID or name. Type .run(" to see its linked scripts.',
  farm: 'Choose which fields get shared machinery first. At dawn the farm runs any remaining scheduled fields in priority order.',
}

function Highlighted({ text, query }: { text: string; query: string }) {
  return highlightMatches(text, query).map((segment, i) =>
    segment.match ? (
      <mark key={i}>{segment.text}</mark>
    ) : (
      <Fragment key={i}>{segment.text}</Fragment>
    ),
  )
}

function ReferenceEntry({ entry, query }: { entry: ApiReferenceEntry; query: string }) {
  return (
    <li>
      <div className="apiNames">
        {entry.snippets.map((snippet, index) => {
          // Explain inputs separately so the reference teaches the parts of a call.
          const start = snippet.lastIndexOf('(')
          const name = start < 0 ? snippet : snippet.slice(0, start)
          const inputs = start < 0 ? null : snippet.slice(start + 1, -1)
          return (
            <Fragment key={snippet}>
              {index > 0 && <span>{entry.separator}</span>}
              <code>
                <Highlighted text={name} query={query} />
              </code>
              {inputs !== null && (
                <span>
                  {inputs ? (
                    <>
                      example input{' '}
                      <code>
                        <Highlighted text={inputs} query={query} />
                      </code>
                    </>
                  ) : (
                    'no input needed'
                  )}
                </span>
              )}
            </Fragment>
          )
        })}
      </div>
      <p>
        <Highlighted text={entry.description} query={query} />
      </p>
      {entry.enumValues.length > 0 && (
        <div className="apiChoices">
          {entry.enumValues.map((value) => (
            <code key={value}>
              <Highlighted text={value} query={query} />
            </code>
          ))}
        </div>
      )}
    </li>
  )
}

export function ApiReference({
  language: editorLanguage,
  field,
  role,
  practice,
  onClose,
}: {
  language: Language
  field: Field
  role?: FleetRole
  practice?: boolean
  onClose: () => void
}) {
  const search = useRef<HTMLInputElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const reference = useRef<HTMLElement>(null)
  const [language, setLanguage] = useState(editorLanguage)
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState<ApiTopic | 'all'>('all')
  const [filter, setFilter] = useState<ApiFilter>('all')

  const trimmed = query.trim()
  // The driving lessons use the original all-in-one tractor API. For jobs
  // and plans, show the selected machine's own commands and examples first.
  const lessons =
    role && role !== 'global' ? [] : searchLessons(lessonsFor(language, !!role), trimmed)
  const all = apiReferenceFor(language, role, practice)
  const entries = useMemo(() => (topic === 'all' ? all : entriesForTopic(all, topic)), [all, topic])
  const counts = useMemo(() => countByKind(entries, trimmed), [entries, trimmed])
  const results = useMemo(
    () => filterApiEntries(entries, trimmed, filter),
    [entries, trimmed, filter],
  )
  const filtered = topic !== 'all' || filter !== 'all'
  const showReference = filtered || results.length > 0 || !lessons.length

  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [query])

  function resetFilters() {
    setTopic('all')
    setFilter('all')
  }

  function updateSearch(value: string) {
    resetFilters()
    setQuery(value)
    search.current?.focus({ preventScroll: true })
  }

  function jumpToReference() {
    reference.current?.focus({ preventScroll: true })
    reference.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <GameScreen
      className="app apiRef"
      aria-label="API guide"
      back={() => (query ? updateSearch('') : onClose())}
      onKeyDown={(event) => {
        if (
          event.key === '/' &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey &&
          !(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
        ) {
          event.preventDefault()
          search.current?.focus()
        }
      }}
    >
      <div className="apiTop">
        <button type="button" className="apiBack" onClick={onClose} aria-label="Back to editor">
          <ArrowLeft size={17} /> <span>Back to editor</span>
        </button>
        <div className="apiSearch">
          <Search size={18} aria-hidden="true" />
          <input
            ref={search}
            type="search"
            maxLength={120}
            value={query}
            autoComplete="off"
            spellCheck={false}
            aria-label={'Search guides and ' + languages[language].name + ' API'}
            placeholder="Search the API…"
            onChange={(e) => updateSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.preventDefault()
                updateSearch('')
              }
            }}
          />
          {query ? (
            <button type="button" aria-label="Clear search" onClick={() => updateSearch('')}>
              <X size={16} />
            </button>
          ) : (
            <kbd aria-hidden="true">/</kbd>
          )}
        </div>
        <label className="apiLanguage">
          <select
            aria-label="Guide language"
            value={language}
            onChange={(e) => {
              if (isLanguage(e.target.value)) setLanguage(e.target.value)
            }}
          >
            {Object.entries(languages).map(([id, option]) => (
              <option key={id} value={id}>
                {option.name}
              </option>
            ))}
          </select>
          <span aria-hidden="true">{language === 'python' ? 'Py' : 'TS'}</span>
          <ChevronDown size={14} />
        </label>
      </div>
      <div className="apiScroll" ref={scroll}>
        {language !== editorLanguage && (
          <p className="apiLanguageNote">
            Your editor is still set to {languages[editorLanguage].name}.
          </p>
        )}
        {lessons.length > 0 && showReference && (
          <button
            type="button"
            className={trimmed ? 'apiJump apiResultsJump' : 'apiJump'}
            onClick={jumpToReference}
          >
            {trimmed ? 'Jump to API results' : 'Jump to API reference'} <ArrowDown size={16} />
          </button>
        )}
        <ApiGuide lessons={lessons} field={field} />
        {showReference && (
          <section
            className="apiDictionary"
            ref={reference}
            tabIndex={-1}
            aria-label="API reference"
          >
            <div className="apiFilters">
              <h2>{role ? scopeNames[role] + ' API' : 'API reference'}</h2>
              <select
                aria-label="Reference topic"
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value as ApiTopic | 'all')
                  setFilter('all')
                }}
              >
                {Object.entries(topics)
                  .filter(([id]) => id === 'all' || entriesForTopic(all, id as ApiTopic).length)
                  .map(([id, label]) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
              </select>
              <select
                aria-label="Reference type"
                value={filter}
                onChange={(e) => setFilter(e.target.value as ApiFilter)}
              >
                {Object.entries(kinds).map(([id, label]) => (
                  <option value={id} key={id}>
                    {label} ({counts[id as ApiFilter]})
                  </option>
                ))}
              </select>
            </div>
            {results.length > 0 ? (
              <>
                <p className="apiIntro">
                  {role ? (
                    instructions[role]
                  ) : (
                    <>
                      Functions perform a task or answer a question. Put inputs inside parentheses
                      after the name. Properties describe what’s true now. Enums give you named
                      choices, like <code>Crop.Wheat</code>.
                    </>
                  )}
                </p>
                <ul>
                  {results.map((entry) => (
                    <ReferenceEntry key={entry.id} entry={entry} query={trimmed} />
                  ))}
                </ul>
              </>
            ) : (
              <div className="apiEmpty">
                <p role="status">
                  {trimmed ? `No entries match “${trimmed}”.` : 'No entries match these filters.'}
                </p>
                {filtered && (
                  <button type="button" onClick={resetFilters}>
                    Reset filters
                  </button>
                )}
                {suggestNamespaces(all).map((term) => (
                  <button type="button" key={term} onClick={() => updateSearch(term)}>
                    {term}
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </GameScreen>
  )
}
