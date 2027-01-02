import { changelog, type ChangelogEntry, type ChangelogItem, type ChangelogLink } from './entries.ts'

export const changelogSections = [
  { key: 'scripts', title: 'Affects existing scripts' },
  { key: 'features', title: 'New and improved' },
  { key: 'fixes', title: 'Fixes' },
] as const

export type ChangelogDay = {
  date: string
  summaries: string[]
  sections: {
    key: (typeof changelogSections)[number]['key']
    title: string
    items: ChangelogItem[]
  }[]
}

// Newest day first. Entries on the same day keep their order in the file.
export function groupByDate(entries: readonly ChangelogEntry[] = changelog): ChangelogDay[] {
  const days = new Map<string, ChangelogEntry[]>()
  for (const entry of entries) days.set(entry.date, [...(days.get(entry.date) ?? []), entry])
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, group]) => ({
      date,
      summaries: group.flatMap((entry) => (entry.summary ? [entry.summary] : [])),
      sections: changelogSections
        .map(({ key, title }) => ({
          key,
          title,
          items: group.flatMap((entry) => entry[key] ?? []),
        }))
        .filter((section) => section.items.length > 0),
    }))
}

const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

export function formatChangelogDate(date: string) {
  return dateFormat.format(new Date(date + 'T00:00:00Z'))
}

export function changelogDocUrl(doc: string) {
  return 'https://github.com/mkccl/AcreOS/blob/main/' + doc
}

const entities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  // Keep Vite from treating entry text as an environment placeholder.
  '%': '&#37;',
}

const escape = (text: string) => text.replace(/[&<>"'%]/g, (char) => entities[char])

const inline = (text: string) =>
  text
    .split('`')
    .map((part, index) => (index % 2 ? `<code>${escape(part)}</code>` : escape(part)))
    .join('')

function renderLink(link: ChangelogLink, game: string) {
  const label = escape(link.label)
  return 'to' in link
    ? `<a class="text-link" href="${escape(game + link.to)}">${label} <i class="icon arrow"></i></a>`
    : `<a class="text-link" href="${escape(changelogDocUrl(link.doc))}" target="_blank" rel="noopener noreferrer">${label} <i class="icon external"></i></a>`
}

function renderItem({ text, link }: ChangelogItem, game: string) {
  return `<li><p>${inline(text)}</p>${link ? renderLink(link, game) : ''}</li>`
}

export function renderChangelog(game: string, entries: readonly ChangelogEntry[] = changelog) {
  return groupByDate(entries)
    .map((day) => {
      const id = 'day-' + escape(day.date)
      const summaries = day.summaries.map((text) => `<p class="summary">${inline(text)}</p>`)
      const sections = day.sections.map(
        ({ key, title, items }) =>
          `<section class="changes" data-kind="${key}"><h3>${title}</h3><ul>${items
            .map((item) => renderItem(item, game))
            .join('')}</ul></section>`,
      )
      return `<li><article class="day" id="${id}" aria-labelledby="${id}-title"><h2 id="${id}-title"><time datetime="${escape(day.date)}">${formatChangelogDate(day.date)}</time></h2><div>${summaries.join('')}${sections.join('')}</div></article></li>`
    })
    .join('\n')
}
