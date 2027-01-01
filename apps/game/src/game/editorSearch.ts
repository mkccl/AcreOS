import { redo, undo } from '@codemirror/commands'
import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  searchKeymap,
  searchPanelOpen,
  setSearchQuery,
} from '@codemirror/search'
import type { EditorState, Extension } from '@codemirror/state'
import { type EditorView, type Panel, runScopeHandlers } from '@codemirror/view'

export const MAX_COUNTED_MATCHES = 1000

export type MatchSummary = {
  total: number
  current: number
  capped: boolean
}

export type MatchStatus = {
  text: string
  announcement: string
  empty: boolean
}

export function summarizeMatches(
  state: EditorState,
  query: SearchQuery,
  limit = MAX_COUNTED_MATCHES,
): MatchSummary {
  if (!query.valid) return { total: 0, current: 0, capped: false }
  const { from: selFrom, to: selTo } = state.selection.main
  const cursor = query.getCursor(state.doc)
  let total = 0
  let current = 0
  let capped = false

  for (;;) {
    const next = cursor.next()
    if (next.done) break
    const { from, to } = next.value
    if (to <= from) continue
    total++
    if (current === 0 && from === selFrom && to === selTo) current = total
    if (total >= limit) {
      capped = !cursor.next().done
      break
    }
  }

  return { total, current, capped }
}

export function formatMatchStatus(query: SearchQuery, summary: MatchSummary): MatchStatus {
  if (!query.valid) return { text: '', announcement: '', empty: false }
  if (summary.total === 0) return { text: '0/0', announcement: 'No matches', empty: true }
  const suffix = summary.capped ? '+' : ''
  const more = summary.capped ? ' or more' : ''
  if (summary.current > 0) {
    return {
      text: `${summary.current}/${summary.total}${suffix}`,
      announcement: `Match ${summary.current} of ${summary.total}${more}`,
      empty: false,
    }
  }
  return {
    text: `${summary.total}${suffix}`,
    announcement: `${summary.total}${more} ${summary.total === 1 ? 'match' : 'matches'}`,
    empty: false,
  }
}

export function handleSearchPanelKeydown(
  view: EditorView,
  event: KeyboardEvent,
  fields: { searchField: HTMLInputElement; replaceField: HTMLInputElement },
): boolean {
  // Never steal Mod+Enter; Game.tsx owns it for running or pausing the script.
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    return false
  }

  if (runScopeHandlers(view, event, 'search-panel')) {
    event.preventDefault()
    if (event.key === 'Escape') event.stopPropagation()
    return true
  }

  if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.altKey) {
    if (event.target === fields.searchField) {
      event.preventDefault()
      if (event.shiftKey) findPrevious(view)
      else findNext(view)
      return true
    }
    if (event.target === fields.replaceField && !event.shiftKey) {
      event.preventDefault()
      if (!view.state.readOnly) replaceNext(view)
      return true
    }
  }

  // Allow undo/redo from panel buttons while keeping native undo inside text inputs.
  if (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    event.target !== fields.searchField &&
    event.target !== fields.replaceField
  ) {
    const key = event.key.toLowerCase()
    if (key === 'z') {
      event.preventDefault()
      if (event.shiftKey) redo(view)
      else undo(view)
      return true
    }
    if (key === 'y' && !event.shiftKey) {
      event.preventDefault()
      redo(view)
      return true
    }
  }

  return false
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function svgIcon(paths: string[], viewBox = '0 0 24 24'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', viewBox)
  svg.setAttribute('width', '14')
  svg.setAttribute('height', '14')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', d)
    svg.appendChild(path)
  }
  return svg
}

function makeButton(options: {
  name: string
  className: string
  label: string
  title: string
  pressed?: boolean
  onClick: () => void
  content: string | Node
}): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.name = options.name
  btn.className = options.className
  btn.setAttribute('aria-label', options.label)
  btn.title = options.title
  if (options.pressed !== undefined) btn.setAttribute('aria-pressed', String(options.pressed))
  btn.addEventListener('click', options.onClick)
  if (typeof options.content === 'string') btn.textContent = options.content
  else btn.appendChild(options.content)
  return btn
}

export function createEditorSearchPanel(view: EditorView): Panel {
  let destroyed = false
  let query = getSearchQuery(view.state)
  let caseSensitive = query.caseSensitive
  let wholeWord = query.wholeWord
  let lastReadOnly = view.state.readOnly

  const searchField = document.createElement('input')
  searchField.type = 'text'
  searchField.name = 'search'
  searchField.className = 'cm-textfield editorSearchInput'
  searchField.placeholder = 'Find'
  searchField.setAttribute('aria-label', 'Find')
  searchField.setAttribute('main-field', 'true')
  searchField.setAttribute('spellcheck', 'false')
  searchField.setAttribute('autocomplete', 'off')
  searchField.setAttribute('autocapitalize', 'off')
  searchField.setAttribute('enterkeyhint', 'search')
  searchField.value = query.search

  const countEl = document.createElement('span')
  countEl.className = 'editorSearchCount'
  countEl.setAttribute('role', 'status')
  countEl.setAttribute('aria-live', 'polite')
  countEl.setAttribute('aria-atomic', 'true')

  const findBox = document.createElement('div')
  findBox.className = 'editorSearchField'
  findBox.append(searchField, countEl)

  const replaceField = document.createElement('input')
  replaceField.type = 'text'
  replaceField.name = 'replace'
  replaceField.className = 'cm-textfield editorSearchInput editorSearchReplaceInput'
  replaceField.placeholder = 'Replace'
  replaceField.setAttribute('aria-label', 'Replace')
  replaceField.setAttribute('spellcheck', 'false')
  replaceField.setAttribute('autocomplete', 'off')
  replaceField.setAttribute('autocapitalize', 'off')
  replaceField.setAttribute('enterkeyhint', 'done')
  replaceField.value = query.replace

  const commit = () => {
    if (destroyed) return
    const next = new SearchQuery({
      search: searchField.value,
      replace: replaceField.value,
      caseSensitive,
      wholeWord,
      literal: true,
    })
    if (!next.eq(query)) {
      query = next
      view.dispatch({ effects: setSearchQuery.of(next) })
    }
  }

  searchField.addEventListener('input', commit)
  searchField.addEventListener('change', commit)
  replaceField.addEventListener('input', commit)
  replaceField.addEventListener('change', commit)

  const caseBtn = makeButton({
    name: 'case',
    className: 'editorSearchBtn editorSearchToggle',
    label: 'Match case',
    title: 'Match case',
    pressed: caseSensitive,
    content: 'Aa',
    onClick: () => {
      caseSensitive = !caseSensitive
      caseBtn.setAttribute('aria-pressed', String(caseSensitive))
      commit()
    },
  })

  const wordBtn = makeButton({
    name: 'word',
    className: 'editorSearchBtn editorSearchToggle',
    label: 'Match whole word',
    title: 'Match whole word',
    pressed: wholeWord,
    content: 'ab',
    onClick: () => {
      wholeWord = !wholeWord
      wordBtn.setAttribute('aria-pressed', String(wholeWord))
      commit()
    },
  })
  wordBtn.classList.add('editorSearchWord')

  const prevBtn = makeButton({
    name: 'prev',
    className: 'editorSearchBtn editorSearchIconBtn',
    label: 'Previous match',
    title: 'Previous match (Shift+Enter)',
    content: svgIcon(['m18 15-6-6-6 6']),
    onClick: () => {
      if (!destroyed) findPrevious(view)
    },
  })

  const nextBtn = makeButton({
    name: 'next',
    className: 'editorSearchBtn editorSearchIconBtn',
    label: 'Next match',
    title: 'Next match (Enter)',
    content: svgIcon(['m6 9 6 6 6-6']),
    onClick: () => {
      if (!destroyed) findNext(view)
    },
  })

  const closeBtn = makeButton({
    name: 'close',
    className: 'editorSearchBtn editorSearchIconBtn',
    label: 'Close find and replace',
    title: 'Close (Esc)',
    content: svgIcon(['M18 6 6 18', 'm6 6 12 12']),
    onClick: () => {
      if (!destroyed) closeSearchPanel(view)
    },
  })

  const replaceBtn = makeButton({
    name: 'replace',
    className: 'editorSearchBtn editorSearchAction',
    label: 'Replace match',
    title: 'Replace current match (Enter)',
    content: 'Replace',
    onClick: () => {
      if (destroyed || view.state.readOnly) return
      commit()
      replaceNext(view)
    },
  })

  const replaceAllBtn = makeButton({
    name: 'replaceAll',
    className: 'editorSearchBtn editorSearchAction',
    label: 'Replace all matches',
    title: 'Replace all matches',
    content: 'Replace all',
    onClick: () => {
      if (destroyed || view.state.readOnly) return
      commit()
      replaceAll(view)
    },
  })

  const findRow = document.createElement('div')
  findRow.className = 'editorSearchRow editorSearchFindRow'
  findRow.append(findBox, caseBtn, wordBtn, prevBtn, nextBtn, closeBtn)

  const replaceRow = document.createElement('div')
  replaceRow.className = 'editorSearchRow editorSearchReplaceRow'
  replaceRow.append(replaceField, replaceBtn, replaceAllBtn)

  const readOnlyNote = document.createElement('div')
  readOnlyNote.className = 'editorSearchReadOnly'
  readOnlyNote.textContent = 'Find only during playback'

  const dom = document.createElement('div')
  dom.className = 'cm-search editorSearch'
  dom.setAttribute('role', 'search')
  dom.setAttribute('aria-label', 'Find and replace')
  dom.append(findRow, replaceRow, readOnlyNote)

  dom.addEventListener('keydown', (event) => {
    if (destroyed) return
    handleSearchPanelKeydown(view, event, { searchField, replaceField })
  })

  const sync = (state: EditorState) => {
    const nextQuery = getSearchQuery(state)
    if (!nextQuery.eq(query)) {
      query = nextQuery
      if (searchField.value !== query.search) searchField.value = query.search
      if (replaceField.value !== query.replace) replaceField.value = query.replace
      caseSensitive = query.caseSensitive
      wholeWord = query.wholeWord
      caseBtn.setAttribute('aria-pressed', String(caseSensitive))
      wordBtn.setAttribute('aria-pressed', String(wholeWord))
    }

    const summary = summarizeMatches(state, query)
    const status = formatMatchStatus(query, summary)
    countEl.textContent = status.text
    countEl.hidden = !status.text
    countEl.dataset.empty = status.empty ? 'true' : 'false'
    if (status.announcement) countEl.setAttribute('aria-label', status.announcement)
    else countEl.removeAttribute('aria-label')

    const readOnly = state.readOnly
    if (readOnly && !lastReadOnly && replaceRow.contains(view.root.activeElement)) {
      searchField.focus()
    }
    replaceRow.hidden = readOnly
    replaceField.disabled = readOnly
    readOnlyNote.hidden = !readOnly
    lastReadOnly = readOnly

    const hasMatches = query.valid && summary.total > 0
    const nextPrevDisabled = !hasMatches
    const nextReplaceDisabled = readOnly || !hasMatches
    const activeEl = view.root.activeElement
    if (
      (nextPrevDisabled && (activeEl === prevBtn || activeEl === nextBtn)) ||
      (nextReplaceDisabled && (activeEl === replaceBtn || activeEl === replaceAllBtn))
    ) {
      searchField.focus()
    }
    prevBtn.disabled = nextPrevDisabled
    nextBtn.disabled = nextPrevDisabled
    replaceBtn.disabled = nextReplaceDisabled
    replaceAllBtn.disabled = nextReplaceDisabled
  }

  return {
    dom,
    top: true,
    mount() {
      sync(view.state)
      searchField.focus()
      searchField.select()
    },
    update(update) {
      if (destroyed) return
      const queryChanged = update.transactions.some((tr) =>
        tr.effects.some((e) => e.is(setSearchQuery)),
      )
      if (
        queryChanged ||
        update.docChanged ||
        update.selectionSet ||
        update.startState.readOnly !== update.state.readOnly
      ) {
        sync(update.state)
      }
    },
    destroy() {
      destroyed = true
    },
  }
}

export function editorSearchExtension(): Extension {
  return search({
    top: true,
    literal: true,
    createPanel: createEditorSearchPanel,
  })
}

export function toggleEditorSearch(view: EditorView): boolean {
  return searchPanelOpen(view.state) ? closeSearchPanel(view) : openSearchPanel(view)
}

export {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  searchKeymap,
  searchPanelOpen,
  setSearchQuery,
}
