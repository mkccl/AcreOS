import { useEffect, useState } from 'react'
import { Check, Play, RotateCcw } from 'lucide-react'
import { initial, position, SECTIONS, type Field } from '../farm'
import type { Language } from '../language'
import { createPlayer } from '../playback'

function PracticeRow({ field }: { field: Field }) {
  const row = field.rows[0]
  const parked = field.last === -1
  const completed = row.state === 'tilled' ? SECTIONS : (row.progress?.sections.length ?? 0)
  const column = position(field)
  const location = parked ? 'Garage' : column ? 'Tile ' + column : 'Field entrance'
  return (
    <div className="practiceRow">
      <div role="status">
        <span>{location}</span>
        <span>
          Row 1 · {completed}/{SECTIONS} tiles tilled
        </span>
      </div>
      <div className="practiceTiles" aria-hidden="true">
        <span>{parked ? 'Home' : 'Start'}</span>
        {Array.from({ length: SECTIONS }, (_, i) => (
          <span key={i} data-tilled={i < completed}>
            {i < completed && <Check size={15} strokeWidth={3} />}C{i + 1}
          </span>
        ))}
        <img src="/farm/tractor.png" alt="" style={{ gridColumn: column + 1 }} />
      </div>
    </div>
  )
}

export function DriveLesson({ language, code }: { language: Language; code: string }) {
  const [start] = useState(() => initial())
  const [field, setField] = useState(start.fields[0])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const finished = !running && field.rows[0].state === 'tilled'

  useEffect(() => {
    if (!running) return
    // Run the same starter as the editor, isolated from the player's farm and drafts.
    const player = createPlayer()
    function fail(message: string) {
      setError(message)
      setRunning(false)
    }
    try {
      const job = player.play({
        language,
        code,
        farm: start,
        fieldId: 0,
        programs: [],
        manual: true,
        fromGarage: true,
        speed: () => 3,
        ready() {},
        stepped() {},
        frame() {},
        commit: (step) => setField(step.state.fields[0]),
        done: () => setRunning(false),
        fail,
      })
      return () => {
        job.stop()
        player.dispose()
      }
    } catch {
      player.dispose()
      fail('Could not start the script. Try again or continue to the shop.')
    }
  }, [running, code, language, start])

  return (
    <div className="tractorLesson">
      <div>
        <p>
          {finished
            ? 'Row 1 is ready for planting. The tractor parked automatically when the script ended.'
            : 'A script gives the tractor instructions. Run this one to till the first row, one tile at a time.'}
        </p>
        <button
          disabled={running}
          onClick={() => {
            setField(start.fields[0])
            setError('')
            setRunning(true)
          }}
        >
          {finished ? <RotateCcw /> : <Play />}
          {running ? 'Running…' : finished ? 'Run again' : 'Run script'}
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
      <PracticeRow field={field} />
    </div>
  )
}
