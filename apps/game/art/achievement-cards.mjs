// Renders the preview pictures that X and Facebook show for shared achievements.
// Run after changing a packet, from apps/game:
//   CHROME=/path/to/chrome node art/achievement-cards.mjs
import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const output = join(root, 'public/achievements')
const page = `<!doctype html><script type="module">
  import '/src/styles.css'
  import { achievements } from '/src/game/achievements.ts'
  import { CARD, drawCard, loadArt } from '/src/game/packetArt.ts'
  const send = (path, body) => fetch('/cards/' + path, { method: 'POST', body })
  try {
    const art = await loadArt()
    for (const achievement of achievements) {
      const canvas = Object.assign(document.createElement('canvas'), CARD)
      drawCard(canvas.getContext('2d'), art, achievement, {})
      await send(achievement.id, await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.86)))
    }
    await send('done', '')
  } catch (error) {
    await send('failed', String(error.stack))
  }
</script>`

const { promise, resolve, reject } = Promise.withResolvers()
let count = 0
const vite = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  cacheDir: 'node_modules/.vite-cards',
  // Writing into public must not wake the watcher.
  server: { watch: null, hmr: false },
  resolve: { tsconfigPaths: true },
  plugins: [
    (await import('@tailwindcss/vite')).default(),
    {
      name: 'cards',
      configureServer(server) {
        server.middlewares.use('/cards', async (request, response) => {
          if (request.method === 'GET') {
            response.setHeader('content-type', 'text/html')
            return response.end(await server.transformIndexHtml('/cards/', page))
          }
          const body = Buffer.concat(await Array.fromAsync(request))
          const name = request.url.slice(1)
          if (name === 'done') resolve()
          else if (name === 'failed') reject(Error(body.toString()))
          else if (/^[a-z-]+$/.test(name)) {
            await writeFile(join(output, name + '.jpg'), body)
            count++
          }
          response.end()
        })
      },
    },
  ],
})
await mkdir(output, { recursive: true })
await vite.listen(0)
const profile = await mkdtemp(join(tmpdir(), 'acreos-cards-'))
const chrome = spawn(process.env.CHROME ?? 'google-chrome', [
  '--headless',
  '--user-data-dir=' + profile,
  '--remote-debugging-port=0',
  `http://localhost:${vite.httpServer.address().port}/cards/`,
])
chrome.on('error', reject)
const timer = setTimeout(() => reject(Error('The browser did not finish in time.')), 60_000)
try {
  await promise
  console.log(count + ' cards written to public/achievements')
} finally {
  clearTimeout(timer)
  chrome.kill()
  await vite.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 5 })
}
