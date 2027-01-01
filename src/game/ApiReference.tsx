import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  apiReferenceFor,
  copySnippet,
  countByKind,
  filterApiEntries,
  highlightMatches,
  suggestNamespaces,
  type ApiFilter,
  type ApiKind,
} from './apiSearch'
import { languages, type Language } from './language'
import './apiReference.css'

const FILTERS: ReadonlyArray<{ id: ApiFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'function', label: 'Functions' },
  { id: 'property', label: 'Properties' },
  { id: 'enum', label: 'Enums' },
]

const KIND_LABELS: Record<ApiKind, string> = {
  function: 'fn',
  property: 'prop',
  enum: 'enum',
}

function Highlighted({ text, query }: { text: string; query: string }) {
  const segments = highlightMatches(text, query)
  return (
    <>
      {segments.map((segment, index) =>
        segment.match ? (
          <mark className="apiRefMark" key={index}>
            {segment.text}
          </mark>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  )
}

type CopyState = {
  snippet: string
  manual: boolean
}

export function ApiReference({ language }: { language: Language }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<ApiFilter>('all')
  const [copied, setCopied] = useState<CopyState | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const manualInput = useRef<HTMLInputElement>(null)
  const copyTimer = useRef<number | undefined>(undefined)

  const languageName = languages[language].name
  const entries = useMemo(() => apiReferenceFor(language), [language])
  const counts = useMemo(() => countByKind(entries, query), [entries, query])
  const results = useMemo(
    () => filterApiEntries(entries, query, filter),
    [entries, query, filter],
  )
  const suggestions = useMemo(() => suggestNamespaces(entries), [entries])

  useEffect(() => {
    window.clearTimeout(copyTimer.current)
    setCopied(null)
  }, [language])

  useEffect(() => {
    return () => window.clearTimeout(copyTimer.current)
  }, [])

  useEffect(() => {
    if (copied?.manual && manualInput.current) {
      manualInput.current.focus()
      manualInput.current.select()
    }
  }, [copied])

  async function handleCopy(snippet: string) {
    window.clearTimeout(copyTimer.current)
    const method = await copySnippet(snippet)
    if (method === 'manual') {
      setCopied({ snippet, manual: true })
      return
    }
    setCopied({ snippet, manual: false })
    copyTimer.current = window.setTimeout(() => {
      setCopied((current) => (current?.snippet === snippet && !current.manual ? null : current))
    }, 2000)
  }

  function resetSearch() {
    setQuery('')
    setFilter('all')
    searchInput.current?.focus()
  }

  const trimmed = query.trim()
  const isFiltered = trimmed.length > 0 || filter !== 'all'
  const copyShortcut =
    typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘C' : 'Ctrl+C'

  return (
    <section className="apiRef" aria-label={languageName + ' API reference'}>
      <div className="apiRefControls">
        <div className="apiRefSearchRow">
          <div className="apiRefSearchBox">
            <Search className="apiRefSearchIcon" aria-hidden="true" />
            <input
              ref={searchInput}
              className="apiRefInput"
              type="search"
              value={query}
              autoComplete="off"
              spellCheck={false}
              aria-label={'Search ' + languageName + ' API'}
              placeholder={'Search ' + languageName + ' API…'}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation()
                  setQuery('')
                }
              }}
            />
            {query && (
              <button
                type="button"
                className="apiRefClearBtn"
                aria-label="Clear search"
                title="Clear search"
                onClick={() => {
                  setQuery('')
                  searchInput.current?.focus()
                }}
              >
                <X />
              </button>
            )}
          </div>
          <span className="apiRefCount" aria-label={results.length + ' of ' + entries.length + ' entries'}>
            {isFiltered ? `${results.length}/${entries.length}` : entries.length}
          </span>
        </div>

        <div className="apiRefFilters" role="group" aria-label="Filter API by kind">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="apiRefChip"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
              <span className="apiRefChipCount">{counts[item.id]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="apiRefList" role={results.length > 0 ? 'list' : undefined}>
        {results.length === 0 ? (
          <div className="apiRefEmpty">
            <p>
              {trimmed
                ? filter === 'all'
                  ? `No ${languageName} API entries match “${trimmed}”.`
                  : `No ${FILTERS.find((f) => f.id === filter)?.label.toLowerCase()} match “${trimmed}” in ${languageName}.`
                : `No entries in this category.`}
            </p>
            <div className="apiRefEmptyActions">
              {filter !== 'all' && counts.all > 0 && (
                <button
                  type="button"
                  className="apiRefActionBtn accent"
                  onClick={() => setFilter('all')}
                >
                  Show all {counts.all} {counts.all === 1 ? 'match' : 'matches'}
                </button>
              )}
              <button type="button" className="apiRefActionBtn" onClick={resetSearch}>
                Reset search
              </button>
            </div>
            {suggestions.length > 0 && (
              <div className="apiRefSuggestions">
                <span>Try:</span>
                {suggestions.map((term) => (
                  <button
                    key={term}
                    type="button"
                    className="apiRefSuggestion"
                    onClick={() => {
                      setFilter('all')
                      setQuery(term)
                      searchInput.current?.focus()
                    }}
                  >
                    {term}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          results.map((entry) => {
            const single = entry.snippets.length === 1
            const singleSnippet = entry.snippets[0]
            const singleCopied = single && copied?.snippet === singleSnippet && !copied.manual
            return (
              <div key={entry.id} className="apiRefCard" role="listitem">
                <div className="apiRefCardHead">
                  {single ? (
                    <>
                      <code className="apiRefSingleCode">
                        <Highlighted text={singleSnippet} query={query} />
                      </code>
                      <span className="apiRefKindTag" data-kind={entry.kind}>
                        {KIND_LABELS[entry.kind]}
                      </span>
                      <button
                        type="button"
                        className={cn('apiRefCopyBtn', singleCopied && 'copied')}
                        aria-label={'Copy ' + singleSnippet}
                        title={'Copy ' + singleSnippet}
                        onClick={() => handleCopy(singleSnippet)}
                      >
                        {singleCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                        {singleCopied ? 'Copied' : 'Copy'}
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="apiRefSnippets">
                        {entry.snippets.map((snippet, index) => {
                          const isCopied = copied?.snippet === snippet && !copied.manual
                          return (
                            <Fragment key={snippet}>
                              {index > 0 && (
                                <span className="apiRefSep" aria-hidden="true">
                                  {entry.separator.trim()}
                                </span>
                              )}
                              <button
                                type="button"
                                className={cn('apiRefSnippetBtn', isCopied && 'copied')}
                                aria-label={'Copy ' + snippet}
                                title={'Copy ' + snippet}
                                onClick={() => handleCopy(snippet)}
                              >
                                <span>
                                  <Highlighted text={snippet} query={query} />
                                </span>
                                {isCopied ? (
                                  <Check aria-hidden="true" />
                                ) : (
                                  <Copy aria-hidden="true" />
                                )}
                              </button>
                            </Fragment>
                          )
                        })}
                      </div>
                      <span className="apiRefKindTag" data-kind={entry.kind}>
                        {KIND_LABELS[entry.kind]}
                      </span>
                    </>
                  )}
                </div>
                <p className="apiRefDesc">
                  <Highlighted text={entry.description} query={query} />
                </p>
                {entry.enumValues.length > 0 && (
                  <div className="apiRefEnums" aria-label="Enum values">
                    {entry.enumValues.map((value) => {
                      const isCopied = copied?.snippet === value && !copied.manual
                      return (
                        <button
                          key={value}
                          type="button"
                          className={cn('apiRefEnumChip', isCopied && 'copied')}
                          aria-label={'Copy ' + value}
                          title={'Copy ' + value}
                          onClick={() => handleCopy(value)}
                        >
                          <span>
                            <Highlighted text={value} query={query} />
                          </span>
                          {isCopied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      <div
        role="status"
        aria-live="polite"
        className={copied ? 'apiRefToastRegion' : 'apiRefSrOnly'}
      >
        {copied && !copied.manual && (
          <div className="apiRefStatusBar">
            <Check aria-hidden="true" />
            <span>
              Copied <code>{copied.snippet}</code>
            </span>
          </div>
        )}
        {copied?.manual && (
          <div className="apiRefStatusBar manual">
            <div className="apiRefStatusHead">
              <span>Clipboard unavailable — press {copyShortcut} to copy:</span>
              <button
                type="button"
                className="apiRefClearBtn"
                aria-label="Dismiss copy box"
                onClick={() => setCopied(null)}
              >
                <X />
              </button>
            </div>
            <div className="apiRefManualRow">
              <input
                ref={manualInput}
                className="apiRefManualInput"
                readOnly
                aria-label="Snippet to copy"
                value={copied.snippet}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation()
                    setCopied(null)
                  }
                }}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
