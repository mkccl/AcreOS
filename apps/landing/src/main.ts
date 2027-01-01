const menu = document.querySelector<HTMLButtonElement>('.toggle')!
const navLinks = document.querySelector<HTMLElement>('#navigation')!

function setMenu(open: boolean) {
  menu.setAttribute('aria-expanded', String(open))
  navLinks.classList.toggle('open', open)
  if (open) navLinks.querySelector('a')?.focus()
}

menu.addEventListener('click', () => setMenu(!navLinks.classList.contains('open')))
document.addEventListener('click', (event) => {
  if (navLinks.classList.contains('open') && !menu.contains(event.target as Node)) setMenu(false)
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && navLinks.classList.contains('open')) {
    setMenu(false)
    menu.focus()
  }
})

const watch = document.querySelector<HTMLAnchorElement>('#watch')!
const trailer = document.querySelector('dialog')!
const film = document.querySelector<HTMLVideoElement>('#film')!
const field = document.querySelector<HTMLVideoElement>('#field')!
const background = document.querySelector<HTMLVideoElement>('#hero-video')!
const motion = document.querySelector<HTMLButtonElement>('#motion')!
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
let wantsMotion = !reducedMotion.matches && !connection?.saveData
let inView = false

// The still matches the first video frame, so the header and scene can appear
// together without waiting for playback or below-the-fold media.
Promise.allSettled([
  document.querySelector<HTMLImageElement>('header .brand')!.decode(),
  document.querySelector<HTMLImageElement>('.landscape')!.decode(),
  document.fonts.load('1rem "Jersey 10"'),
  document.fonts.load('500 1rem "Geist Variable"', 'A'),
]).then(() => document.documentElement.classList.remove('starting'))

// A manual pause survives scrolling, tab changes and opening the full trailer.
function syncBackground() {
  if (!wantsMotion || !inView || document.hidden || trailer.open) {
    background.pause()
    return
  }
  if (!background.src) background.src = background.dataset.src!
  background.play().catch((error) => {
    if (error.name === 'NotAllowedError') wantsMotion = false
    updateMotionControl()
  })
}

function updateMotionControl() {
  const label = background.paused ? 'Play background video' : 'Pause background video'
  motion.setAttribute('aria-label', label)
  motion.title = label
  motion.classList.toggle('playing', !background.paused)
}

motion.hidden = false
motion.addEventListener('click', () => {
  wantsMotion = background.paused
  syncBackground()
})
background.addEventListener('playing', () => {
  background.classList.add('ready')
  updateMotionControl()
})
background.addEventListener('pause', updateMotionControl)
background.addEventListener('error', () => {
  background.classList.remove('ready')
  motion.hidden = true
  wantsMotion = false
})
reducedMotion.addEventListener('change', () => {
  wantsMotion = !reducedMotion.matches && !connection?.saveData
  syncBackground()
})
document.addEventListener('visibilitychange', syncBackground)
new IntersectionObserver(([entry]) => {
  inView = entry.isIntersecting
  syncBackground()
}).observe(background)

watch.addEventListener('click', (event) => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  field.pause()
  trailer.showModal()
  syncBackground()
  if (!film.src) film.src = watch.href
  // Native controls stay available if the browser blocks playback.
  film.play().catch(() => {})
})
trailer.addEventListener('click', (event) => {
  if (event.target === trailer) trailer.close()
})
trailer.addEventListener('close', () => {
  film.pause()
  film.currentTime = 0
  syncBackground()
})

const languages = document.querySelectorAll<HTMLButtonElement>('.languages button')
for (const button of languages) {
  button.addEventListener('click', () => {
    for (const option of languages) {
      option.setAttribute('aria-pressed', String(option === button))
      document.getElementById(option.getAttribute('aria-controls')!)!.hidden = option !== button
    }
  })
}

const run = document.querySelector<HTMLButtonElement>('#run')!
const label = run.querySelector('span')!
run.addEventListener('click', () => {
  if (field.paused) {
    field.play().catch(() => {
      field.controls = true
    })
  } else field.pause()
})

function updateExample() {
  run.classList.toggle('playing', !field.paused)
  label.textContent = field.ended
    ? 'Replay example'
    : field.paused
      ? 'Play example'
      : 'Pause example'
}
for (const event of ['play', 'pause', 'ended']) field.addEventListener(event, updateExample)

// The expanded topic owns the illustration beside it.
for (const summary of document.querySelectorAll('.topics summary')) {
  summary.addEventListener('click', (event) => {
    if (summary.parentElement?.hasAttribute('open')) event.preventDefault()
  })
}
