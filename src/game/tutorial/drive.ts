import { initial, plan, SECTIONS, STEP_LENGTH, type Field } from '../farm.ts'
import type { Language } from '../language.ts'
import type { TutorialLevel } from './levels.ts'

type Frame = { code: string; title: string; detail: string; field: Field }

// Show the result of each block on a practice farm. Group the same commands
// into longer blocks as the player gets more comfortable with code.
export function driveLesson(language: Language, level: TutorialLevel): Frame[] {
  const python = language === 'python'
  const command = (call: string) => 'tractor.' + call + (python ? '' : ';')
  const drive = command(python ? 'drive_to_field()' : 'driveToField()')
  const select = command('move(field.rows[0])')
  const move = command('move(Direction.Right)')
  const work = command('work()')
  const park = command('park()')
  const loop = python
    ? 'for direction in tractor.route:\n    tractor.move(direction)\n    tractor.work()'
    : 'for (const direction of tractor.route) {\n  tractor.move(direction);\n  tractor.work();\n}'

  const frames: Frame[] = []
  let farm = initial()
  function show(title: string, detail: string, code: string) {
    frames.push({ title, detail, code, field: farm.fields[0] })
  }

  if (level === 'beginner') {
    show(
      'Your first tractor ride',
      'A script is a list of instructions. Try them one at a time to prepare a row for planting. No typing needed.',
      '',
    )
  }
  farm = plan(farm, 'drive', '', 1).state
  // The entrance already faces row 1, so selecting it emits no movement.
  if (level === 'beginner') {
    show(
      'Leave the garage',
      'This command drives the tractor to the field with the cultivator attached.',
      drive,
    )
    show(
      'Select row 1',
      'Rows count from zero in code. Row 1 is straight ahead. C1 to C5 mark its five columns, one tile each.',
      select,
    )
  } else if (level === 'intermediate') {
    show(
      'Drive to row 1',
      'Manual runs start in the garage. Drive out, then select a row by its zero-based index.',
      drive + '\n' + select,
    )
  }
  for (let tile = 0; tile < SECTIONS; tile++) {
    farm = plan(farm, 'move', 'right', 1).state
    if (tile === 0 && level === 'beginner') {
      show(
        'Move right',
        `One move crosses a single ${STEP_LENGTH} m tile. The soil is still untouched.`,
        move,
      )
    }
    farm = plan(farm, 'work', '0', 1).state
    if (tile === 0 && level !== 'expert') {
      show(
        'Work tile 1',
        'The cultivator loosens the soil on the tile you just crossed. Work all five tiles before planting the row.',
        level === 'beginner' ? work : move + '\n' + work,
      )
    }
  }
  if (level !== 'expert') {
    show(
      'Finish the row',
      'A loop repeats instructions. Here tractor.route gives the directions for the four remaining tiles. Each time, the tractor moves and then works.',
      loop,
    )
  }
  farm = plan(farm, 'park', '', 1).state
  if (level === 'expert') {
    show(
      'Tractor quick reference',
      'Drive out, select a zero-based row, then cross and work one 8 m tile at a time. Park to change tools. Manual runs also park automatically at the end.',
      [drive, select, move, work, loop, park].join('\n'),
    )
  } else {
    show(
      'Park the tractor',
      'Manual runs park automatically at the end. To switch tools mid-script, park first, then attach the seeder in the garage.',
      park,
    )
  }
  return frames
}
