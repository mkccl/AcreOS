// Opens both sites in headless Chrome and checks their layout at three window
// sizes, then plays the debug demo and coding practice with and without WebGL.
// It never calls Gemini. Run from anywhere:
//   CHROME=/path/to/chrome node apps/game/scripts/check-ui.mjs [--only <text>] [--shots <folder>]
// --only runs the checks whose name contains the text, such as "375x812 /debug".
// --shots keeps a screenshot of every checked state.
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer as createSocket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createServer } from 'vite'
import { debugPresets } from '../src/game/coachDemo.ts'

const { values: options } = parseArgs({
  options: { only: { type: 'string', default: '' }, shots: { type: 'string' } },
})
const shots = options.shots && resolve(options.shots)
if (shots) await mkdir(shots, { recursive: true })

const viewports = [
  { width: 1440, height: 900 },
  { width: 900, height: 760 },
  { width: 375, height: 812, mobile: true },
]

// Keep a developer's keys and database out of the checks.
Object.assign(process.env, {
  ACREOS_GEMINI_ENABLED: 'false',
  GEMINI_API_KEY: '',
  GOOGLE_API_KEY: '',
  GOOGLE_CLIENT_ID: '',
  ACREOS_DEV_EMAIL: '',
  ACREOS_DB_PATH: ':memory:',
})

// --- Browser -----------------------------------------------------------------

async function launch(...flags) {
  const profile = await mkdtemp(join(tmpdir(), 'acreos-ui-'))
  const chrome = spawn(
    process.env.CHROME ?? 'google-chrome',
    [
      '--headless',
      '--user-data-dir=' + profile,
      '--remote-debugging-port=0',
      '--no-first-run',
      '--mute-audio',
      '--hide-scrollbars',
      ...flags,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  )
  const exited = new Promise((done) => chrome.once('exit', done))
  const address = await new Promise((done, fail) => {
    let output = ''
    chrome.on('error', fail)
    chrome.on('exit', () => fail(Error('Chrome stopped before it was ready.\n' + output)))
    chrome.stderr.on('data', (data) => {
      output += data
      const found = output.match(/DevTools listening on (\S+)/)
      if (found) done(found[1])
    })
  })
  const socket = new WebSocket(address)
  await new Promise((done, fail) => {
    socket.onopen = done
    socket.onerror = () => fail(Error('Could not connect to Chrome.'))
  })
  const calls = new Map()
  const sessions = new Map()
  let last = 0
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params, sessionId } = JSON.parse(data)
    if (!id) return sessions.get(sessionId)?.(method, params)
    const call = calls.get(id)
    calls.delete(id)
    if (error) call?.reject(Error(error.message))
    else call?.resolve(result)
  }
  socket.onclose = () => {
    for (const { reject } of calls.values()) reject(Error('Chrome closed the connection.'))
  }
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++last
      calls.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params, sessionId }))
    })
  return {
    send,
    sessions,
    async close() {
      await send('Browser.close').catch(() => {})
      await exited
      await rm(profile, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}

// --- Code that runs in the page ------------------------------------------------

const inPage = () => {
  const scope = () => [...document.querySelectorAll('dialog[open]')].at(-1) ?? document
  const controls = 'a[href], button, input, select, summary, textarea, [role="button"]'
  const shown = (el) =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    !el.closest('[inert]')
  const name = (el) =>
    (
      el.getAttribute('aria-label') ||
      el
        .getAttribute('aria-labelledby')
        ?.split(' ')
        .map((id) => document.getElementById(id)?.textContent)
        .join(' ') ||
      [...(el.labels ?? [])].map((label) => label.textContent).join(' ') ||
      el.innerText ||
      el.querySelector('img[alt]')?.alt ||
      el.title ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim()
  // A CSS selector, or "text=" and the start of a control's name.
  const find = (target) => {
    if (!target.startsWith('text=')) return [...scope().querySelectorAll(target)].find(shown)
    const text = target.slice(5).toLowerCase()
    return [...scope().querySelectorAll(controls)].find(
      (el) => shown(el) && name(el).toLowerCase().startsWith(text),
    )
  }
  const place = (el) => {
    const { left, top, width, height } = el.getBoundingClientRect()
    return { left, top, width, height, right: left + width, bottom: top + height }
  }
  // How far an element sticks out sideways, past the window or a box that clips it.
  const hidden = (el, width) => {
    const box = place(el)
    let limit = { left: 0, right: width }
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const { overflowX, position } = getComputedStyle(parent)
      if (overflowX !== 'visible') {
        const clip = place(parent)
        limit = {
          left: Math.max(limit.left, clip.left),
          right: Math.min(limit.right, clip.right),
        }
      }
      if (position === 'fixed') break
    }
    return Math.max(limit.left - box.left, box.right - limit.right)
  }
  const audit = (width, mobile) => {
    const problems = []
    const page = document.documentElement
    if (page.scrollWidth > width || innerWidth > width)
      problems.push(`the page is ${Math.max(page.scrollWidth, innerWidth)}px wide`)
    for (const el of scope().querySelectorAll(controls)) {
      if (!shown(el) || el.closest('.monaco-editor, .cm-editor')) continue
      // A label takes clicks for its input.
      const box = place(el.type === 'checkbox' ? (el.labels[0] ?? el) : el)
      // Screen reader controls and inputs that are drawn by their label.
      if (box.width <= 1 || box.height <= 1) continue
      const label = `"${name(el) || el.className || el.tagName}"`
      if (!name(el)) problems.push(`${label} has no accessible name`)
      const out = hidden(el, width)
      if (out > 1) problems.push(`${label} is cut off by ${Math.round(out)}px`)
      for (const icon of el.querySelectorAll('svg, img')) {
        if (!shown(icon)) continue
        const { left, right } = place(icon)
        const spill = Math.max(box.left - left, right - box.right)
        if (right > left && spill > 1.5)
          problems.push(`the icon of ${label} spills out by ${Math.round(spill)}px`)
      }
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      for (let node; (node = walker.nextNode());) {
        if (!node.data.trim() || !node.parentElement.checkVisibility({ opacityProperty: true }))
          continue
        if (el.tagName === 'SELECT' || node.parentElement.closest('.sr-only, select')) continue
        range.selectNodeContents(node)
        const text = range.getBoundingClientRect()
        // Labels that open beside an icon or end in an ellipsis are meant to overflow.
        const styles = []
        for (let p = node.parentElement; p && p !== el.parentElement; p = p.parentElement)
          styles.push(getComputedStyle(p))
        if (styles.some((s) => s.textOverflow === 'ellipsis' || s.position === 'absolute')) continue
        const spill = Math.max(box.left - text.left, text.right - box.right)
        if (text.width && spill > 1.5)
          problems.push(`the text of ${label} spills out by ${Math.round(spill)}px`)
      }
      if (
        mobile &&
        (box.width < 24 || box.height < 24) &&
        getComputedStyle(el).display !== 'inline'
      )
        problems.push(
          `${label} is a ${Math.round(box.width)}x${Math.round(box.height)}px touch target`,
        )
    }
    return [...new Set(problems)]
  }
  const locate = (target) => {
    const el = find(target)
    if (!el) return
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    const box = place(el)
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    const top = document.elementFromPoint(x, y)
    return {
      ...box,
      x,
      y,
      hit: !!top && (el.contains(top) || top.contains(el)),
      cover: top?.outerHTML.slice(0, 120),
    }
  }
  const look = (el) => {
    const parts = [el, el.parentElement].flatMap((e) => [
      [e, null],
      [e, '::before'],
      [e, '::after'],
    ])
    return parts
      .map(([e, pseudo]) => {
        const s = getComputedStyle(e, pseudo)
        const outline = s.outlineStyle === 'none' ? '' : s.outlineWidth + s.outlineColor
        return [outline, s.boxShadow, s.backgroundColor, s.borderColor, s.filter].join()
      })
      .join('|')
  }
  // True when keyboard focus changes how the control looks.
  const focusShows = async (target) => {
    const el = find(target)
    if (!el) return false
    const before = document.activeElement
    before?.blur()
    const plain = look(el)
    el.focus({ preventScroll: true, focusVisible: true })
    await new Promise((done) => setTimeout(done, 250))
    const ringed = document.activeElement === el && look(el) !== plain
    el.blur()
    before?.focus?.({ preventScroll: true })
    return ringed
  }
  // The code on screen without whitespace, because long lines can wrap.
  const script = () => {
    const lines = [...document.querySelectorAll('.cm-content .cm-line, .view-lines .view-line')]
    const top = new Map(lines.map((line) => [line, place(line).top]))
    return lines
      .sort((a, b) => top.get(a) - top.get(b))
      .map((line) => line.textContent)
      .join('')
      .replace(/[\s\u200b]/g, '')
  }
  window.checkUi = { find, audit, locate, focusShows, script, name }
}

// --- Pages -------------------------------------------------------------------

const failures = []
let checks = 0

// Three.js reports missing WebGL as an error before the game falls back to the table.
const webglOff = /WebGL/

async function openPage(browser, title, url, viewport, { webgl = true, api } = {}) {
  const problems = []
  const expect = (ok, message) => {
    checks++
    if (!ok) problems.push(message)
  }
  const { browserContextId } = await browser.send('Target.createBrowserContext')
  const { targetId } = await browser.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => browser.send(method, params, sessionId)
  const errors = []
  const note = (text) => {
    if (!webgl && webglOff.test(text)) return
    errors.push(text.slice(0, 600))
  }
  browser.sessions.set(sessionId, (method, params) => {
    if (method === 'Runtime.exceptionThrown') {
      const { exception, text } = params.exceptionDetails
      note('uncaught ' + (exception?.description ?? exception?.value ?? text))
    } else if (method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(params.type))
      note('console.error ' + params.args.map((a) => a.description ?? a.value).join(' '))
    else if (method === 'Log.entryAdded' && params.entry.level === 'error')
      note(`${params.entry.text} ${params.entry.url ?? ''}`)
    else if (method === 'Fetch.requestPaused') void answer(params).catch(() => {})
  })
  async function answer({ requestId, request }) {
    const { status = 200, type = 'application/json', body } = await api(request)
    await send('Fetch.fulfillRequest', {
      requestId,
      responseCode: status,
      responseHeaders: [{ name: 'content-type', value: type }],
      body: Buffer.from(body).toString('base64'),
    })
  }
  const { width, height, mobile = false } = viewport
  await Promise.all([
    send('Page.enable'),
    send('Runtime.enable'),
    send('Log.enable'),
    send('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1 }),
    // Pages that share a browser all behave as the active tab.
    send('Emulation.setFocusEmulationEnabled', { enabled: true }),
    send('Emulation.setTouchEmulationEnabled', { enabled: mobile }),
    send('Page.addScriptToEvaluateOnNewDocument', { source: `(${inPage})()` }),
    api &&
      send('Fetch.enable', {
        patterns: [{ urlPattern: '*/api/coach*' }, { urlPattern: 'https://accounts.google.com/*' }],
      }),
  ])

  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (exceptionDetails)
      throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  const q = JSON.stringify
  const page = {
    evaluate,
    expect,
    problems,
    async goto(address) {
      await send('Page.navigate', { url: address })
      await page.until(`location.href !== 'about:blank' && document.readyState === 'complete'`)
    },
    async until(expression, what = expression, timeout = 20_000) {
      const end = Date.now() + timeout
      while (Date.now() < end) {
        // A navigation can end the evaluation.
        if (await evaluate(`!!(${expression})`).catch(() => false)) return
        await sleep(60)
      }
      throw Error(`timed out waiting for ${what}`)
    },
    has: (target) => evaluate(`!!checkUi.find(${q(target)})`),
    see: (target, timeout) => page.until(`checkUi.find(${q(target)})`, target, timeout),
    text: (selector) =>
      evaluate(`document.querySelector(${q(selector)})?.innerText.replace(/\\s+/g, ' ') ?? ''`),
    script: () => evaluate('checkUi.script()'),
    async click(target) {
      await page.see(target)
      const at = await evaluate(`checkUi.locate(${q(target)})`)
      if (!at.hit) throw Error(`${target} is covered by ${at.cover}`)
      const event = { x: at.x, y: at.y, button: 'left', clickCount: 1 }
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...event })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...event })
      await sleep(80)
    },
    async type(text) {
      await send('Input.insertText', { text })
      await sleep(150)
    },
    async key(key, code = key, modifiers = 0) {
      const windowsVirtualKeyCode = { Tab: 9, Escape: 27, End: 35, ArrowDown: 40 }[key]
      const event = { key, code, modifiers, windowsVirtualKeyCode }
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
      await sleep(80)
    },
    async choose(selector, value) {
      await evaluate(`{
        const select = document.querySelector(${q(selector)})
        select.value = ${q(value)}
        select.dispatchEvent(new Event('change', { bubbles: true }))
      }`)
      await sleep(80)
    },
    // Checks the whole layout, then that each key control is on screen and usable.
    async check(state, required = []) {
      await sleep(250)
      const found = await evaluate(`checkUi.audit(${width}, ${mobile})`)
      for (const problem of found) expect(false, `${state}: ${problem}`)
      checks++
      await page.shot(state)
      for (const target of required) {
        const at = await evaluate(`checkUi.locate(${q(target)})`)
        expect(at, `${state}: ${target} is missing`)
        if (!at) continue
        expect(at.width > 0 && at.height > 0, `${state}: ${target} has no size`)
        expect(
          at.left >= -0.5 && at.right <= width + 0.5,
          `${state}: ${target} spans ${Math.round(at.left)}–${Math.round(at.right)}px`,
        )
        expect(at.hit, `${state}: ${target} is covered by ${at.cover}`)
      }
    },
    async focusRings(targets) {
      await page.key('Tab')
      for (const target of targets)
        expect(
          await evaluate(`checkUi.focusShows(${q(target)})`),
          `${target} shows no keyboard focus`,
        )
    },
    async shot(state) {
      if (!shots) return
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      const file = `${title} ${state}`.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')
      await writeFile(join(shots, file + '.png'), data, 'base64')
    },
    async close() {
      checks++
      for (const error of new Set(errors)) expect(false, error)
      browser.sessions.delete(sessionId)
      await browser.send('Target.disposeBrowserContext', { browserContextId })
    },
  }
  await page.goto(url)
  return page
}

// --- Debug demo --------------------------------------------------------------

const presets = debugPresets.map((preset) => preset.label)
const restore = 'text=Restore previous script'
const coachButton = '.consoleTabs button[aria-haspopup="dialog"]'
const ready = `document.querySelector('main.app:not([inert]) .run:not(:disabled):not([aria-disabled="true"])')`
const pressed = (label) =>
  `[...document.querySelectorAll('.presetPill')].some((pill) =>
    pill.innerText === ${JSON.stringify(label)} && pill.getAttribute('aria-pressed') === 'true')`
const idle = `/Run script/.test(document.querySelector('.run').innerText)`

async function runScript(page) {
  await page.choose('[aria-label="Simulation speed"]', '10')
  await page.click('.run')
  await page.until(`!${idle}`, 'the run to start', 15_000)
  await page.until(idle, 'the run to finish', 40_000)
}

async function appendComment(page, text) {
  await page.click('.cm-content, .view-lines')
  // Ctrl+End, or Cmd+Down on a Mac.
  if (process.platform === 'darwin') await page.key('ArrowDown', 'ArrowDown', 4)
  else await page.key('End', 'End', 2)
  await page.type('\n' + text)
  await page.until(
    `checkUi.script().includes(${JSON.stringify(text.replaceAll(' ', ''))})`,
    'the typed comment',
  )
}

async function applyFix(page) {
  await page.click('text=Review fix')
  await page.check('coach fix', ['text=Use this script', 'text=Back to hint'])
  await page.click('text=Use this script')
  await page.until(`!document.querySelector('dialog[open]')`, 'the coach to close')
}

async function checkRows(page, webgl) {
  await page.click('text=View rows 2, 4, 6')
  await page.until(`!document.querySelector('dialog[open]')`, 'the coach to close')
  if (webgl) return page.check('highlighted rows')
  const rows = await page.evaluate(`(() => {
    const rows = [...document.querySelectorAll('.rows tbody tr')]
    const look = (row) => {
      const s = getComputedStyle(row)
      const head = getComputedStyle(row.cells[0])
      return [s.outlineStyle, s.boxShadow, head.backgroundColor, head.color, head.boxShadow].join()
    }
    const plain = look(rows[0])
    const box = document.querySelector('.rows').getBoundingClientRect()
    return rows.map((row, i) => {
      const at = row.getBoundingClientRect()
      return {
        row: i + 1,
        marked: row.dataset.highlighted === 'true',
        named: /highlighted/.test(row.cells[0].getAttribute('aria-label')),
        distinct: look(row) !== plain,
        inView: at.top >= box.top - 1 && at.bottom <= box.bottom + 1,
      }
    })
  })()`)
  page.expect(rows.length === 6, `the field table has ${rows.length} rows`)
  for (const { row, marked, named, distinct, inView } of rows) {
    const wanted = row % 2 === 0
    page.expect(marked === wanted, `row ${row} is ${marked ? '' : 'not '}marked in the table`)
    page.expect(named === wanted, `row ${row} is ${named ? '' : 'not '}announced as highlighted`)
    page.expect(
      distinct === wanted,
      `row ${row} ${distinct ? 'looks' : 'does not look'} highlighted`,
    )
    page.expect(inView, `row ${row} is cut off in the table`)
  }
  await page.check('highlighted rows')
}

async function debugDemo(page, webgl = true) {
  await page.until(ready, 'the demo to start')
  const pills = presets.map((label) => 'text=' + label)
  await page.check('start', ['.run', coachButton, '.inspectScript', 'text=Exit demo', ...pills])
  await page.focusRings(['.run', coachButton, '.leaveDemo', '.replay', '.presetPill', '.jobLink'])
  page.expect(
    await page.evaluate(`(({ scrollWidth, clientWidth }) => scrollWidth <= clientWidth)(
      document.querySelector('.machine b'))`),
    'the field name is cut short',
  )
  if (!webgl) page.expect(await page.has('.field.simple .rows table'), 'the field table is missing')

  for (const label of [...presets.slice(1), presets[0]]) {
    await page.click('text=' + label)
    await page.until(pressed(label), label + ' to be selected')
    await page.check(label, [...pills, '.run'])
  }
  await page.click(coachButton)
  await page.check('coach before a run', ['text=Close coach', 'text=Back to field'])
  await page.click('text=Back to field')

  await runScript(page)
  await page.see('text=See Gemini example')
  await page.check('after the run', ['.run', coachButton, 'text=See Gemini example'])
  await page.click(coachButton)
  await page.see('text=What Gemini inspected')
  page.expect(
    (await page.text('.lessonSource')).startsWith('Saved Gemini example'),
    'the coach does not name the saved example',
  )
  await page.check('saved example', ['text=Review fix', 'text=Back to field', 'text=View rows'])
  await page.focusRings([
    'text=Close coach',
    'text=View rows',
    '.choices button',
    'text=Review fix',
  ])
  await page.click('text=What Gemini inspected')
  await page.until(`document.querySelector('.coachInspected[open] dl')`, 'the inspected details')
  await page.click('.choices button')
  await page.check('saved example open')
  await checkRows(page, webgl)
}

async function undoFix(page) {
  await page.until(ready, 'the demo to start')
  const starter = await page.script()
  await runScript(page)

  // An applied fix can be undone, and the undo goes away afterwards.
  page.expect(!(await page.has(restore)), 'the undo shows before a fix is applied')
  await page.click(coachButton)
  await applyFix(page)
  await page.until(`!checkUi.script().includes('[::2]')`, 'the fix in the editor')
  await page.check('fix applied', [restore, '.run'])
  await page.focusRings([restore])
  await page.click(restore)
  await page.until(`checkUi.script().includes('[::2]')`, 'the starter in the editor')
  page.expect((await page.script()) === starter, 'the undo did not restore the starter')
  page.expect(!(await page.has(restore)), 'the undo stays after it was used')

  // The player's own code survives a fix and a look at the other language.
  await appendComment(page, '# my own note')
  await runScript(page)
  await page.click(coachButton)
  await page.check('local hint', ['text=Back to field'])
  const own = await page.script()
  await applyFix(page)
  await page.until(`!checkUi.script().includes('[::2]')`, 'the fix in the editor')
  await page.choose('[aria-label="Script language"]', 'typescript')
  await page.until(`checkUi.script().includes('driveToField')`, 'the TypeScript draft')
  page.expect(!(await page.has(restore)), 'the undo shows for the other language')
  await page.choose('[aria-label="Script language"]', 'python')
  await page.until(`checkUi.script().includes('drive_to_field')`, 'the Python draft')
  await page.click(restore)
  await page.until(`checkUi.script().includes('[::2]')`, 'the own script in the editor')
  page.expect((await page.script()) === own, 'the undo did not restore the player’s own script')

  // Finishing the harvest and switching the bug both end the undo.
  await page.click('text=' + presets[1])
  await page.click('text=' + presets[0])
  await runScript(page)
  await page.click(coachButton)
  await applyFix(page)
  await page.see(restore)
  await page.click('text=' + presets[1])
  page.expect(!(await page.has(restore)), 'the undo stays after switching the bug')
  await page.click('text=' + presets[0])
  await runScript(page)
  await page.click(coachButton)
  await applyFix(page)
  await runScript(page)
  await page.see('text=Try next bug')
  page.expect(!(await page.has(restore)), 'the undo stays after the harvest')
  await page.check('harvest complete', ['text=Try next bug', 'text=Try coding practice'])
}

// A stand-in for the server, so the live screens need neither a key nor the network.
function fakeCoach() {
  const state = { confirmed: false, hold: undefined, lesson: undefined }
  const api = async ({ url, method }) => {
    if (url.startsWith('https://accounts.google.com')) return { type: 'text/javascript', body: '' }
    if (method === 'PUT') state.confirmed = true
    if (method === 'PUT') return { body: 'null' }
    if (method === 'GET')
      return {
        body: JSON.stringify({
          player: null,
          google: { clientId: 'check-ui', nonce: 'nonce' },
          guest: { session: 'guest', confirmed: state.confirmed, left: 6 },
        }),
      }
    await state.hold
    return { body: JSON.stringify(state.lesson) }
  }
  return { state, api }
}

const sections = (code) => ({
  note: 'Every row stops after section 4 because `tractor.route[:4]` drops the last step.',
  rows: [1, 2, 3, 4, 5, 6],
  line: 7,
  quiz: {
    question: 'How many steps does `tractor.route[:4]` keep?',
    choices: ['The first four steps of the route', 'All five steps of the route, in order'],
    correct: 0,
    explanation: 'A slice that ends at 4 keeps steps 0 to 3, so the last section stays ripe.',
  },
  code,
})

async function liveCoach(page, state) {
  await page.until(ready, 'the demo to start')
  await page.click('text=' + presets[1])
  const starter = debugPresets[1].starters.python
  await runScript(page)
  await page.click('.logs button')
  await page.see('input[type="checkbox"]')
  await page.check('access', ['text=Close coach'])
  await page.click('input[type="checkbox"]')
  const { promise, resolve: reply } = Promise.withResolvers()
  state.hold = promise
  state.lesson = sections(starter.replace('[:4]', ''))
  await page.click('.geminiAccess .pixel-button:not(:disabled)')
  await page.until(`document.querySelector('.coachPipeline')`, 'the pipeline')
  await page.check('pipeline', ['text=Stop waiting', 'text=Close coach'])
  reply()
  await page.until(`document.querySelector('.fixTest[data-passed]')`, 'the tested fix')
  await page.click('text=What Gemini inspected')
  await page.check('live answer', ['text=Review fix', 'text=Ask again', 'text=Back to field'])
  await page.click('text=Review fix')
  await page.check('live fix', ['text=Use this script'])
  await page.click('text=Back to hint')
  state.lesson = sections(starter.replace('[:4]', '[:3]'))
  await page.click('text=Ask again')
  await page.until(`document.querySelector('.fixTest[data-passed="false"]')`, 'the failed fix')
  await page.check('failed fix', ['text=Ask again', 'text=Back to field'])
}

// --- Other pages -------------------------------------------------------------

async function practice(page, webgl = true) {
  await page.until(ready, 'practice to start')
  const required = ['.run', '.inspectScript', coachButton]
  await page.check('start', required)
  await page.focusRings(['.run', coachButton])
  if (!webgl) page.expect(await page.has('.field.simple .rows table'), 'the field table is missing')
  await runScript(page)
  await page.check('after the run', required)
  await page.click(coachButton)
  await page.see('text=Back to field')
  await page.check('coach', ['text=Close coach', 'text=Back to field'])
  await page.click('text=Close coach')
}

async function game(page) {
  await page.until(ready, 'the game to start')
  await page.check('start', ['.run'])
}

const links = (paths) => paths.map((path) => `a[href$="${path}"]`)

const routes = {
  '/': async (page) => {
    await page.see('.main-menu')
    await page.until(`!document.querySelector('.main-menu').inert`, 'the menu')
    const menu = links(['/debug', '/challenges', '/practice', '/models'])
    await page.check('menu', ['text=New game', ...menu])
    await page.focusRings(menu)
  },
  '/challenges': async (page) => {
    await page.see('text=Back to menu')
    await page.check('list', ['text=Back to menu', '.challengeList li a'])
    await page.focusRings(['text=Back to menu', '.challengeList li a'])
    await page.click('.challengeList li a')
    await game(page)
  },
  '/demo': game,
  '/models': async (page) => {
    await page.see('.gallery-filters button')
    await page.check('gallery', ['.gallery-filters button', 'text=Main menu'])
    await page.focusRings(['.gallery-filters button'])
  },
}

const landing = {
  '/': async (page) => {
    await page.until(`!document.documentElement.classList.contains('starting')`, 'the page')
    await page.check('top', ['.brand', '#watch'])
  },
  '/changelog': async (page) => page.check('top', ['.brand']),
}

// --- Run ---------------------------------------------------------------------

async function freePort() {
  const socket = createSocket()
  await new Promise((done) => socket.listen(0, '127.0.0.1', done))
  const { port } = socket.address()
  await new Promise((done) => socket.close(done))
  return port
}

const ports = { game: await freePort(), landing: await freePort() }
const origins = {
  game: `http://localhost:${ports.game}`,
  landing: `http://localhost:${ports.landing}`,
}
process.env.VITE_GAME_URL = origins.game
process.env.VITE_LANDING_URL = origins.landing

const servers = []
const browsers = []
const queue = []
function scenario(name, url, viewport, play, { webgl = true, api } = {}) {
  const title = `${viewport.width}x${viewport.height} ${name}${webgl ? '' : ' without WebGL'}`
  if (!title.includes(options.only)) return
  queue.push(async () => {
    const started = Date.now()
    let problems = []
    try {
      const page = await openPage(browsers[webgl ? 0 : 1], title, url, viewport, { webgl, api })
      problems = page.problems
      try {
        await play(page, webgl)
      } catch (error) {
        await page.shot('failed').catch(() => {})
        page.expect(false, error.message)
      }
      await page.close()
    } catch (error) {
      problems.push(error.message)
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(1)
    console.log(`${problems.length ? '✗' : '✓'} ${title} (${seconds}s)`)
    for (const problem of problems) {
      console.log('    ' + problem)
      failures.push(`${title}: ${problem}`)
    }
  })
}

for (const viewport of viewports) {
  for (const webgl of [true, false]) {
    scenario('/debug', origins.game + '/debug', viewport, debugDemo, { webgl })
    scenario('/debug undo', origins.game + '/debug', viewport, undoFix, { webgl })
    scenario('/practice', origins.game + '/practice', viewport, practice, { webgl })
  }
  const { state, api } = fakeCoach()
  const live = (page) => liveCoach(page, state)
  scenario('/debug live coach', origins.game + '/debug', viewport, live, { api })
  for (const [path, play] of Object.entries(routes))
    scenario(path, origins.game + path, viewport, play)
  for (const [path, play] of Object.entries(landing))
    scenario('landing ' + path, origins.landing + path, viewport, play)
}

if (!queue.length) {
  console.error(`No check matches "${options.only}".`)
  process.exit(1)
}

try {
  await Promise.all(
    Object.entries(ports).map(async ([app, port]) => {
      const root = fileURLToPath(new URL(`../../${app}`, import.meta.url))
      const server = await createServer({
        root,
        configFile: join(root, 'vite.config.ts'),
        logLevel: 'silent',
        cacheDir: 'node_modules/.vite-check-ui',
        server: { port, strictPort: true, watch: null, hmr: false },
      })
      servers.push(server)
      await server.listen()
    }),
  )
  browsers.push(
    await launch('--enable-unsafe-swiftshader'),
    await launch('--disable-webgl', '--disable-webgl2', '--disable-3d-apis'),
  )
  // Vite rebuilds its cache when a page needs new dependencies, which breaks
  // pages that are already open. Load everything once before checking.
  const warm = async (path) => {
    const page = await openPage(browsers[0], 'warm-up', origins.game + path, viewports[0])
    await sleep(3000)
    await page.close()
  }
  await Promise.all(['/debug', ...Object.keys(routes)].map(warm))
  checks = 0
  // A few pages at a time, so the 3D scenes still run at full speed.
  const worker = async () => {
    for (let next; (next = queue.shift());) await next()
  }
  await Promise.all(Array.from({ length: 5 }, worker))
} finally {
  // The servers wait for the browsers to hang up.
  const closed = async () => {
    await Promise.all(browsers.map((browser) => browser.close()))
    await Promise.all(servers.map((server) => server.close()))
  }
  await Promise.race([closed().catch(() => {}), sleep(5000)])
}

if (failures.length) console.error(`\n${failures.length} of ${checks} checks failed.`)
else console.log(`\nAll ${checks} checks passed.`)
process.exit(failures.length ? 1 : 0)
