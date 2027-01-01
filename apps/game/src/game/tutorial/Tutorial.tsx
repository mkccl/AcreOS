import { useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronLeft, Play, ScanEye, Wheat } from 'lucide-react'
import { position, SECTIONS, type Field } from '../farm'
import { languages, type Language } from '../language'
import { driveLesson } from './drive'
import { levels, type TutorialLevel } from './levels'
import { ShopLesson } from './ShopLesson'
import './tutorial.css'

function PracticeRow({ field }: { field: Field }) {
  const row = field.rows[0]
  const parked = field.last === -1
  const completed = row.state === 'tilled' ? SECTIONS : (row.progress?.sections.length ?? 0)
  const column = position(field)
  const location = parked ? 'Garage' : column ? 'Tile ' + column : 'Field entrance'
  return (
    <div className="practiceRow">
      <div>
        <span>{location}</span>
        <span>
          Row 1 · {completed}/{SECTIONS} tiles tilled
        </span>
      </div>
      <div className="practiceTiles" aria-hidden="true">
        <span>{parked ? 'Home' : 'Start'}</span>
        {Array.from({ length: SECTIONS }, (_, i) => (
          <span key={i} data-tilled={i < completed} data-current={i === field.pendingSection}>
            {i < completed && <Check size={15} strokeWidth={3} />}C{i + 1}
          </span>
        ))}
        <img src="/farm/tractor.png" alt="" style={{ gridColumn: column + 1 }} />
      </div>
    </div>
  )
}

function FirstDelivery({ level, language }: { level: TutorialLevel; language: Language }) {
  return (
    <>
      <h3>Your first delivery</h3>
      <p>The local bakery wants six crates of wheat by day 3. Deliver them to earn $800.</p>
      <ol className="tutorialTasks">
        {level === 'beginner' && (
          <li>
            <ScanEye />
            <span>
              A new farm comes with the first script ready. Use <b>Preview</b> to see what it will
              do before you commit any changes.
            </span>
          </li>
        )}
        <li>
          <Play />
          <span>
            In {languages[language].file}, the starter uses a loop to work all five tiles. Choose{' '}
            <b>Run script</b> to cultivate row 1. Use <b>Load next script</b> in the Console and run
            it to finish all six rows.
          </span>
        </li>
        <li>
          <Wheat />
          <span>
            Load and run the planting script. Choose <b>Next day</b>, then load and run the harvest
            script. Deliver the wheat in <b>Contracts</b>.
          </span>
        </li>
      </ol>
      <p>Replay this tutorial any time from the Field guide.</p>
    </>
  )
}

type Props = {
  level: TutorialLevel
  setLevel: (level: TutorialLevel) => void
  language: Language
  close: () => void
}

export function Tutorial({ level, setLevel, language, close }: Props) {
  const [step, setStep] = useState(0)
  const frames = useMemo(() => driveLesson(language, level), [language, level])
  const frame = frames[step]
  const shop = step === frames.length
  const last = step === frames.length + 1
  const tutorial = useRef<HTMLDivElement>(null)
  function go(next: number) {
    setStep(next)
    const content = tutorial.current?.closest('.menuContent')
    if (content) content.scrollTop = 0
  }

  return (
    <div className="tutorial" ref={tutorial}>
      <div className="tutorialMeta">
        <select
          aria-label="Coding experience"
          value={level}
          onChange={(e) => {
            setLevel(e.target.value as TutorialLevel)
            go(0)
          }}
        >
          {Object.entries(levels).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
        <span>
          Step {step + 1} of {frames.length + 2}
        </span>
      </div>
      <progress value={step + 1} max={frames.length + 2} aria-label="Tutorial progress" />
      <div aria-live="polite" aria-atomic={!shop}>
        {frame ? (
          <>
            <h3>{frame.title}</h3>
            <p>{frame.detail}</p>
            <PracticeRow field={frame.field} />
            {frame.code && (
              <pre>
                <span>{languages[language].name}</span>
                <code>{frame.code}</code>
              </pre>
            )}
          </>
        ) : shop ? (
          <>
            <h3>Shop for upgrades</h3>
            <ShopLesson level={level} />
          </>
        ) : (
          <FirstDelivery level={level} language={language} />
        )}
      </div>
      {!last && <p className="tutorialNote">Practice only. Your farm and code stay unchanged.</p>}
      <footer>
        {!last && <button onClick={close}>Skip</button>}
        <div className="spacer" />
        {step > 0 && (
          <button onClick={() => go(step - 1)}>
            <ChevronLeft /> Back
          </button>
        )}
        <button className="primary" onClick={() => (last ? close() : go(step + 1))}>
          {last
            ? 'Go to farm'
            : shop
              ? 'First delivery'
              : (frames[step + 1]?.title ?? 'Visit shop')}
          <ArrowRight />
        </button>
      </footer>
    </div>
  )
}
