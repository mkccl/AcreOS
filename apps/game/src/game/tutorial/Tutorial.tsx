import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronLeft, CodeXml, Play, ScanEye, ShieldCheck, Wheat } from 'lucide-react'
import { GameScreen } from '@/components/ui/game-screen'
import { PixelButton } from '@/components/ui/pixel-button'
import { STEP_LENGTH } from '../farm'
import { languages, type Language } from '../language'
import { samplesFor } from '../scripts'
import { DriveLesson } from './DriveLesson'
import { ShopLesson } from './ShopLesson'
import './tutorial.css'

const steps = [
  { title: 'Meet your tractor', next: 'Work your first field' },
  { title: 'Work your first field', next: 'Visit shop' },
  { title: 'Shop for upgrades', next: 'First delivery' },
  { title: 'Your first delivery', next: 'Go to farm' },
]

const scenes = [
  {
    image: '/guide/drive.webp',
    title: 'Drive to row 1',
    detail: 'Your tractor starts in the garage with a cultivator ready to till the soil.',
  },
  {
    image: '/guide/till.webp',
    title: 'Work five tiles',
    detail: `Move ${STEP_LENGTH} m and till the soil. Repeat until the whole row is ready for planting.`,
  },
  {
    image: '/shop/a84.webp',
    title: 'Park the tractor',
    detail: 'Park to change tools. Manual runs park automatically at the end.',
  },
]

function Storyboard() {
  return (
    <ol className="storyboard">
      {scenes.map(({ image, title, detail }) => (
        <li key={title}>
          <img src={image} alt="" />
          <div className="sceneCopy">
            <h2>{title}</h2>
            {detail}
          </div>
        </li>
      ))}
    </ol>
  )
}

function CodeGuide({ language, code }: { language: Language; code: string }) {
  return (
    <div className="codeGuide">
      <pre>
        <code>{code}</code>
      </pre>
      <div>
        <h2>First row · {languages[language].name}</h2>
        <details>
          <summary>Explain this code</summary>
          <ol>
            <li>
              <code>if</code> checks the tool. The tractor parks and switches to the cultivator if
              needed.
            </li>
            <li>If the tractor is in the garage, it drives out.</li>
            <li>
              <code>for</code> repeats two commands for each tile on <code>tractor.route</code>.
            </li>
            <li>
              <code>move</code> crosses a tile. <code>work</code> tills that tile.
            </li>
          </ol>
        </details>
      </div>
    </div>
  )
}

function FirstDelivery() {
  return (
    <>
      <p>The local bakery wants six crates of wheat by day 3. Deliver them to earn $800.</p>
      <ol className="tutorialTasks">
        <li>
          <ScanEye />
          <span>
            On a new farm, the first script is ready. Choose <b>Preview</b> to see what it will do
            before you change your field.
          </span>
        </li>
        <li>
          <Play />
          <span>
            Choose <b>Run script</b> to cultivate row 1. Use <b>Load next script</b> in the Console
            and run it to finish all six rows.
          </span>
        </li>
        <li>
          <Wheat />
          <span>
            Load and run the planting script. Choose <b>Next day</b> to let the wheat ripen, then
            load and run the harvest script. Deliver the wheat in <b>Contracts</b>.
          </span>
        </li>
      </ol>
      <p>Replay this tutorial any time from the Field guide.</p>
    </>
  )
}

export function Tutorial({ language, close }: { language: Language; close: () => void }) {
  const [step, setStep] = useState(0)
  const [showCode, setShowCode] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const codeToggle = useRef<HTMLButtonElement>(null)
  const code = samplesFor(language)['First row']
  const codeView = showCode && step !== 1
  const story = step === 0 && !showCode
  const last = step === steps.length - 1

  useLayoutEffect(() => {
    const screen = heading.current?.closest('.tutorial')
    if (screen) screen.scrollTop = 0
    heading.current?.focus({ preventScroll: true })
  }, [step, codeView])

  // On the field step, code expands above the toggle without replacing the lesson.
  useLayoutEffect(() => {
    if (step === 1 && showCode) codeToggle.current?.scrollIntoView({ block: 'nearest' })
  }, [step, showCode])

  function go(next: number) {
    setShowCode(false)
    setStep(next)
  }

  return (
    <GameScreen className="tutorial" data-story={story} aria-label="Farm tutorial" back={close}>
      <div className="tutorialLayout">
        <header className="tutorialMeta">
          <span>
            Step {step + 1} of {steps.length}
            {steps.map(({ title }, i) => (
              <i key={title} data-active={i <= step} />
            ))}
          </span>
          <button onClick={close}>Skip tutorial</button>
        </header>
        <section className="tutorialLesson">
          {!story && <span className="lessonTag">Field guide</span>}
          <div className="lessonHeading">
            <h1 ref={heading} tabIndex={-1}>
              {codeView ? 'First row script' : steps[step].title}
            </h1>
            {!last && (
              <span className="tutorialNote">
                <ShieldCheck /> Practice only · No changes saved
              </span>
            )}
          </div>
          {story && <Storyboard />}
          {step === 1 && <DriveLesson language={language} code={code} />}
          {step === 2 && (
            <div hidden={showCode}>
              <ShopLesson />
            </div>
          )}
          {last && !showCode && <FirstDelivery />}
          {showCode && <CodeGuide language={language} code={code} />}
          <footer>
            <button
              ref={codeToggle}
              className="viewCode"
              aria-expanded={showCode}
              onClick={() => setShowCode(!showCode)}
            >
              <CodeXml /> {showCode ? 'Hide code' : 'View code'}
            </button>
            {step > 0 && (
              <button onClick={() => go(step - 1)}>
                <ChevronLeft /> Back
              </button>
            )}
            <PixelButton tone="primary" onClick={() => (last ? close() : go(step + 1))}>
              {steps[step].next}
              <ArrowRight />
            </PixelButton>
          </footer>
        </section>
      </div>
    </GameScreen>
  )
}
