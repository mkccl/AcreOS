import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { build, createServer } from 'vite'

import { changelog } from '../src/changelog/entries.ts'
import {
  changelogDocUrl,
  changelogSections,
  formatChangelogDate,
  groupByDate,
  renderChangelog,
} from '../src/changelog/render.ts'

const repo = new URL('../../../', import.meta.url)
const entry = (id, date, rest = {}) => ({ id, date, features: [{ text: id }], ...rest })

function anchors(markdown) {
  return new Set(
    [...markdown.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) =>
      heading
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s/g, '-'),
    ),
  )
}

test('published changelog entries are valid', () => {
  assert.ok(changelog.length > 0)
  const ids = new Set()
  for (const item of changelog) {
    assert.match(item.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${item.id} is kebab-case`)
    assert.ok(!ids.has(item.id), `${item.id} is unique`)
    ids.add(item.id)
    assert.match(item.date, /^\d{4}-\d{2}-\d{2}$/)
    assert.equal(new Date(item.date).toISOString().slice(0, 10), item.date)

    const changes = changelogSections.flatMap(({ key }) => item[key] ?? [])
    assert.ok(changes.length > 0, `${item.id} lists at least one change`)
    for (const text of [item.summary ?? 'ok', ...changes.map((change) => change.text)]) {
      assert.ok(text.trim(), `${item.id} has no empty text`)
      assert.equal(text.split('`').length % 2, 1, `unclosed backtick in: ${text}`)
      assert.doesNotMatch(text, /\*\*|\]\(/, `only backticks render in: ${text}`)
    }
    for (const { link } of changes) {
      if (!link) continue
      assert.ok(link.label.trim(), `${item.id} link has a label`)
      if ('to' in link) continue
      const [path, anchor] = link.doc.split('#')
      const file = new URL(path, repo)
      assert.ok(file.href.startsWith(repo.href) && existsSync(file), `${path} exists`)
      if (anchor) assert.ok(anchors(readFileSync(file, 'utf8')).has(anchor), `${link.doc} exists`)
    }
  }
  assert.equal(changelogDocUrl('README.md'), 'https://github.com/mkccl/AcreOS/blob/main/README.md')
})

test('entries group by date with script changes first', () => {
  const days = groupByDate([
    entry('old', '2027-01-02'),
    entry('fix', '2027-01-05', { features: [], fixes: [{ text: 'fixed' }] }),
    entry('late', '2027-01-03', { summary: 'Late' }),
    entry('api', '2027-01-05', { scripts: [{ text: 'moved' }] }),
  ])
  assert.deepEqual(
    days.map((day) => day.date),
    ['2027-01-05', '2027-01-03', '2027-01-02'],
  )
  assert.deepEqual(
    days[0].sections.map((section) => section.key),
    ['scripts', 'features', 'fixes'],
  )
  assert.deepEqual(days[1].summaries, ['Late'])
  assert.equal(formatChangelogDate('2027-01-02'), 'January 2, 2027')
})

test('rendered entries escape HTML and resolve links', () => {
  const html = renderChangelog('https://play.example.org', [
    entry('a', '2027-01-02', {
      features: [
        { text: 'Use `a < b` & <b>', link: { label: 'Go', to: '/models' } },
        { text: 'Docs', link: { label: 'Read', doc: 'README.md' } },
      ],
    }),
  ])
  assert.match(html, /Use <code>a &lt; b<\/code> &amp; &lt;b&gt;/)
  assert.match(html, /href="https:\/\/play\.example\.org\/models"/)
  assert.match(html, /href="https:\/\/github\.com\/mkccl\/AcreOS\/blob\/main\/README\.md" target="_blank"/)
})

test('the development server and static build include the changelog page', async (t) => {
  const previous = process.env.VITE_GAME_URL
  t.after(() => {
    if (previous === undefined) delete process.env.VITE_GAME_URL
    else process.env.VITE_GAME_URL = previous
  })
  const check = (html, origin) => {
    assert.ok(html.includes(renderChangelog(origin)))
    assert.doesNotMatch(html, /%VITE_|<!-- changelog -->/)
  }

  process.env.VITE_GAME_URL = ''
  const server = await createServer({
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => server.close())
  const source = readFileSync('changelog.html', 'utf8')
  check(await server.transformIndexHtml('/changelog', source), 'http://localhost:3100')

  process.env.VITE_GAME_URL = 'https://play.example.org/'
  const result = await build({ logLevel: 'silent', build: { write: false } })
  check(result.output.find((file) => file.fileName === 'changelog.html').source, 'https://play.example.org')
})
