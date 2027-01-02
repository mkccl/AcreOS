import { Fragment, useState } from 'react'
import { Check, ChevronDown, Play, RotateCcw } from 'lucide-react'
import { rowProperties, type Lesson, type RowProperty } from './apiLessons'
import { SECTIONS, type Field } from './farm'

function Explanation({ text }: { text: string }) {
  return (
    <p>
      {text
        .split('`')
        .map((part, i) =>
          i % 2 ? <code key={i}>{part}</code> : <Fragment key={i}>{part}</Fragment>,
        )}
    </p>
  )
}

function focusPlayer(element: HTMLVideoElement | HTMLButtonElement | null) {
  element?.focus({ preventScroll: true })
}

function LessonVideo({ lesson }: { lesson: Lesson }) {
  const [mode, setMode] = useState<'poster' | 'video' | 'retry'>('poster')
  const retry = mode === 'retry'
  const poster = '/guide/' + lesson.id + '.jpg'
  return (
    <div className="apiPlayer">
      {mode === 'video' ? (
        <video
          ref={focusPlayer}
          aria-label={lesson.title}
          aria-describedby={'about-' + lesson.id}
          src={'/guide/' + lesson.id + '.mp4'}
          poster={poster}
          muted
          playsInline
          autoPlay
          controls
          onError={() => setMode('retry')}
        />
      ) : (
        <button
          type="button"
          ref={retry ? focusPlayer : undefined}
          aria-label={(retry ? 'Retry video: ' : 'Play video: ') + lesson.title}
          onClick={() => setMode('video')}
        >
          <img alt="" src={poster} loading="lazy" />
          <span>
            {retry ? (
              <>
                <RotateCcw size={18} /> Retry video
              </>
            ) : (
              <Play size={20} fill="currentColor" />
            )}
          </span>
          <small>0:06</small>
        </button>
      )}
    </div>
  )
}

function RowInspector({ field }: { field: Field }) {
  const [index, setIndex] = useState(0)
  const [property, setProperty] = useState<RowProperty>('state')
  const selected = Math.min(index, field.rows.length - 1)
  return (
    <div className="apiInspector" role="group" aria-label="Inspect your field">
      <select
        aria-label="Field row"
        value={selected}
        onChange={(e) => setIndex(Number(e.target.value))}
      >
        {field.rows.map((_, i) => (
          <option key={i} value={i}>
            Row {i + 1}
          </option>
        ))}
      </select>
      <select
        aria-label="Row property"
        value={property}
        onChange={(e) => setProperty(e.target.value as RowProperty)}
      >
        {Object.entries(rowProperties).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
      <output>
        {field.name} · <code>row.{property}</code> →{' '}
        <strong>{field.rows[selected][property]}</strong>
      </output>
    </div>
  )
}

function SectionDiagram({ rows }: { rows: number[][] }) {
  return (
    <div className="apiDiagram">
      {rows.map((finished, i) => (
        <div
          key={i}
          role="img"
          aria-label={`Row ${i + 1}, finished sections ${finished.join(' and ')}`}
        >
          {Array.from({ length: SECTIONS }, (_, index) => {
            const done = finished.includes(index + 1)
            return (
              <span key={index} data-done={done}>
                {done && <Check size={14} />}
                {index + 1}
              </span>
            )
          })}
        </div>
      ))}
    </div>
  )
}

export function ApiGuide({ lessons, field }: { lessons: Lesson[]; field: Field }) {
  if (!lessons.length) return null
  return (
    <div
      className="apiLessons"
      onPlay={(event) => {
        for (const video of event.currentTarget.querySelectorAll('video')) {
          if (video !== event.target) video.pause()
        }
      }}
    >
      {lessons.map((lesson) => (
        <section key={lesson.id} className="apiLesson" aria-labelledby={'title-' + lesson.id}>
          <h2 id={'title-' + lesson.id}>
            <img src={'/menu/' + lesson.icon + '.svg'} width="32" height="32" alt="" />
            {lesson.title}
          </h2>
          {lesson.image ? (
            <div className="apiPlayer">
              <img src={lesson.image.src} data-cutout={lesson.image.cutout} alt="" loading="lazy" />
            </div>
          ) : (
            <LessonVideo lesson={lesson} />
          )}
          <p id={'about-' + lesson.id}>{lesson.description}</p>
          <Explanation text={lesson.concept} />
          {lesson.id === 'stage' && <RowInspector field={field} />}
          {lesson.more && (
            <details>
              <summary>
                {lesson.more.title}
                <ChevronDown size={17} />
              </summary>
              <SectionDiagram rows={lesson.more.sections} />
              <Explanation text={lesson.more.explanation} />
            </details>
          )}
        </section>
      ))}
    </div>
  )
}
