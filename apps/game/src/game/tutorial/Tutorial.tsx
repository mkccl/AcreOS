import { Popover } from '@base-ui/react/popover'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import type { useSimulation } from '../useSimulation'
import { lessons, type Lesson, type TutorialJob } from './lessons'
import './tutorial.css'

// Space between the card and what it points at, and around the edge of the screen.
const gap = 18
const margin = 10
const controls = {
  run: '.runbar',
  scripts: '.fleetControls',
  // Only an open job shows its ID.
  scriptId: '.workspace .scriptId',
  coach: '.consoleTabs [aria-haspopup="dialog"]',
  nextDay: '.field .tomorrow',
  shop: '.farmNav [aria-label="Shop"]',
}
type Control = keyof typeof controls
const atTop = (control?: Control) => control === 'scripts' || control === 'scriptId'
const inEditor = (control?: Control) => atTop(control) || control === 'run'

type Props = {
  sim: ReturnType<typeof useSimulation>
  app: RefObject<HTMLElement | null>
  // Begin above the farm the first time a player sees it.
  opening: boolean
  // The machine the open script drives, if it isn't the field's tractor.
  worker?: string
  // The editor holds the script recommended for this field.
  starterLoaded: boolean
  // The machine job open in the editor.
  job?: TutorialJob
  // Open a job so its ID shows, and return to the previous file afterwards.
  showJob: () => void
  leaveJob: () => void
  // The last script stopped with an error.
  failed: boolean
  // A menu or the shop is open on top of the farm.
  covered: boolean
  // Full view hides the scripts.
  wide: boolean
  showWorkspace: () => void
  close: () => void
}

// Introduces the machines, scripts, coach, Next day and shop in the running game. Every control
// stays usable, and nothing here changes the farm or the code in its scripts.
export function Tutorial({
  sim,
  app,
  opening,
  worker,
  starterLoaded,
  job,
  showJob,
  leaveJob,
  failed,
  covered,
  wide,
  showWorkspace,
  close,
}: Props) {
  const { farm, fieldId, running } = sim
  const [step, setStep] = useState(0)
  const steps = lessons(farm, fieldId, starterLoaded, job)
  const lesson = steps[step]
  const last = step === steps.length - 1
  const inWorkspace = inEditor(lesson.control) || lesson.control === 'coach'
  const open = !covered && !running
  const nextButton = useRef<HTMLButtonElement>(null)
  const [card, setCard] = useState<HTMLElement | null>(null)
  const [selection] = useState(sim.focusedId)
  const selected = useRef<string>(undefined)
  const [width, setWidth] = useState(innerWidth)
  // Narrow screens put the workspace below the field. Keep in step with farm-hud.css.
  const stacked = width <= 850
  const find = (selector: string) => app.current!.querySelector<HTMLElement>(selector)!
  const selector = !lesson.control
    ? '.farmDock'
    : lesson.control === 'scriptId' && !job
      ? controls.scripts
      : controls[lesson.control]
  // Stay beside the toolbar that holds the ID, so the card leaves its menu clear.
  const anchor = find(lesson.control === 'scriptId' && job ? '.workspace .tabs' : selector)

  useEffect(() => {
    const resize = () => setWidth(innerWidth)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  function go(to: number) {
    if (lesson.control === 'scriptId') leaveJob()
    if (steps[to].control === 'scriptId') showJob()
    setStep(to)
  }

  function finish() {
    if (lesson.control === 'scriptId') leaveJob()
    sim.showcase()
    // Keep a machine the player picked along the way.
    if (sim.focusedId === selected.current) sim.focusMachine(selection)
    close()
  }

  // Trying the first script or advancing the day completes its lesson.
  // Opening the shop completes the last one.
  const before = useRef(farm)
  useEffect(() => {
    if (running) before.current = farm
    else if (lesson.control === 'run' && farm !== before.current && !failed) go(step + 1)
    else if (lesson.control === 'nextDay' && farm.day > before.current.day) go(step + 1)
  }, [running])
  useEffect(() => {
    if (covered && last) finish()
  }, [covered])

  // Show the scripts for their lessons. Going back to Full view moves past them.
  useLayoutEffect(() => {
    if (inWorkspace) showWorkspace()
  }, [step])
  useEffect(() => {
    if (wide && inWorkspace) go(steps.findIndex((l) => l.control === 'nextDay'))
  }, [wide])

  // Where the field and workspace share one column, scroll the control and card into view.
  useLayoutEffect(() => {
    if (!stacked || !card) return
    const { top, bottom } = anchor.getBoundingClientRect()
    const space = card.offsetHeight + gap + margin
    const scrolled = app.current!.scrollTop
    app.current!.scrollTop =
      !lesson.control || lesson.control === 'nextDay'
        ? 0
        : scrolled + (atTop(lesson.control) ? top - space : bottom + space - innerHeight)
  }, [step, width, card, wide])

  // Point the camera before the first frame so the usual opening view never shows.
  // Turning a phone moves the panels, so it takes a new shot.
  const shot = running || lesson.control ? 'work' : `${step} ${width}`
  const framed = useRef<string>(undefined)
  useLayoutEffect(() => {
    // Machines need the card first, to fit in the space it leaves.
    if (framed.current === shot || (shot !== 'work' && !card)) return
    const machine = shot === 'work' ? (worker ?? steps[0].machine) : lesson.machine
    if (sim.focusedId !== machine) sim.focusMachine(machine)
    selected.current = machine
    if (shot === 'work') sim.showcase(machine, { follow: true })
    else {
      const field = find('.field').getBoundingClientRect()
      const dock = find('.farmDock').getBoundingClientRect().top
      const status = find('.farmStatus').getBoundingClientRect().bottom
      const order = find('.mission').getBoundingClientRect().bottom
      const space = card!.offsetHeight + gap
      // Stacked layouts show the card below the dock, or over the field on a short screen.
      const bottom = stacked ? Math.min(dock, innerHeight - space) : dock - space
      // The order covers the width of a narrow field.
      const top = stacked && order < bottom - 100 ? order : status
      const share = (y: number) => (y - field.top) / field.height
      sim.showcase(machine, {
        clear: [share(top), share(bottom)],
        opening: opening && framed.current === undefined,
      })
    }
    framed.current = shot
  }, [shot, card])

  return (
    <>
      {open && (
        <Spotlight
          key={job && lesson.control === 'scriptId' ? job.scriptId + job.unit.id : selector}
          lesson={lesson}
          selector={selector}
          find={find}
        />
      )}
      <Popover.Root
        open={open}
        onOpenChange={(_, details) => {
          // Only Escape leaves. Clicks elsewhere belong to the game.
          const { reason, event } = details
          details.cancel()
          if (reason === 'escape-key' && !event.defaultPrevented) {
            event.preventDefault()
            finish()
          }
        }}
      >
        <Popover.Portal>
          <Popover.Positioner
            className="tutorialPositioner"
            anchor={anchor}
            side={
              inEditor(lesson.control)
                ? stacked
                  ? 'top'
                  : 'left'
                : lesson.control === 'coach'
                  ? 'top'
                  : stacked || lesson.control === 'nextDay'
                    ? 'bottom'
                    : 'top'
            }
            align={
              lesson.control === 'nextDay'
                ? 'end'
                : atTop(lesson.control) && !stacked
                  ? 'start'
                  : 'center'
            }
            sideOffset={gap}
            collisionPadding={margin}
            collisionAvoidance={{
              // The dock is at the bottom in Full view.
              side: lesson.control === 'shop' || lesson.control === 'coach' ? 'flip' : 'shift',
              align: 'shift',
            }}
            sticky
          >
            <Popover.Popup
              ref={setCard}
              className="tutorialCard"
              aria-live="polite"
              initialFocus={() =>
                document.activeElement?.closest('input, select, textarea, [contenteditable]')
                  ? false
                  : nextButton.current
              }
              finalFocus={() =>
                document.activeElement?.closest('.tutorialCard') ? find('.runbar .run') : false
              }
            >
              <div className="tutorialPanel">
                <header>
                  <Popover.Title>{lesson.title}</Popover.Title>
                  <span
                    className="tutorialSteps"
                    role="img"
                    aria-label={`Step ${step + 1} of ${steps.length}`}
                  >
                    {steps.map(({ title }, i) => (
                      <i key={title} data-done={i <= step || undefined} />
                    ))}
                  </span>
                </header>
                <Popover.Description>
                  {lesson.control === 'scriptId' && job
                    ? lesson.text.split(/`([^`]+)`/).map((part, i) =>
                        i % 2 ? (
                          <span key={i} className="tutorialId">
                            {part}
                            <ChevronDown aria-hidden />
                          </span>
                        ) : (
                          part
                        ),
                      )
                    : lesson.text}
                </Popover.Description>
                {lesson.example && (
                  <code className="tutorialExample">
                    {lesson.example.split('.run(')[0]}.<wbr />
                    run({lesson.example.split('.run(')[1]}
                  </code>
                )}
                <footer>
                  {!last && (
                    <button type="button" className="tutorialSkip" onClick={finish}>
                      Skip tutorial
                    </button>
                  )}
                  {step > 0 && <PixelButton onClick={() => go(step - 1)}>Back</PixelButton>}
                  <PixelButton
                    ref={nextButton}
                    tone="primary"
                    onClick={() => (last ? finish() : go(step + 1))}
                  >
                    {last ? 'Start farming' : 'Next'}
                    <ArrowRight aria-hidden />
                  </PixelButton>
                </footer>
              </div>
              {lesson.control ? (
                <Popover.Arrow className="tutorialArrow" />
              ) : (
                <i className="tutorialArrow" data-side="bottom" aria-hidden />
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </>
  )
}

// Dims everything but the part of the game the card describes.
function Spotlight({
  lesson,
  selector,
  find,
}: {
  lesson: Lesson
  selector: string
  find: (selector: string) => HTMLElement
}) {
  const light = useRef<HTMLDivElement>(null)
  const { control } = lesson
  useLayoutEffect(() => {
    const target = find(inEditor(control) ? '.workspace' : control ? selector : '.field')
    const hint = control && find(selector)
    hint?.toggleAttribute('data-hint', true)
    function follow() {
      const { left, top, width, height } = target.getBoundingClientRect()
      const edge = control && !inEditor(control) ? 4 : 0
      Object.assign(light.current!.style, {
        left: left - edge + 'px',
        top: top - edge + 'px',
        width: width + 2 * edge + 'px',
        height: height + 2 * edge + 'px',
      })
    }
    follow()
    const observer = new ResizeObserver(follow)
    observer.observe(target)
    // The dock moves with the field, for example in Full view.
    observer.observe(find('.field'))
    window.addEventListener('resize', follow)
    window.addEventListener('scroll', follow, true)
    return () => {
      hint?.toggleAttribute('data-hint', false)
      observer.disconnect()
      window.removeEventListener('resize', follow)
      window.removeEventListener('scroll', follow, true)
    }
  }, [control, selector])
  return <div ref={light} className="tutorialLight" />
}
