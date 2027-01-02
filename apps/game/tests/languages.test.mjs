import { harvesterIds } from '../src/game/harvesters.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompletionContext } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import { gameCompletions } from '../src/game/gameCompletions.ts'
import { farmCompletions } from '../src/game/completions.ts'
import { equipTractor, buyHarvester, initial, purchase, routeMinutes, SHIFT_MINUTES, tractors } from '../src/game/farm.ts'
import { accept, canDeliver, offers } from '../src/game/market.ts'
import { priceOutlook } from '../src/game/storage.ts'
import { timeline } from '../src/game/playback.ts'
import { compilePlan } from '../src/game/planner.ts'
import { prepare } from '../src/game/prepare.ts'
import { saveFile } from '../src/game/programLibrary.ts'
import { pythonRunner } from '../src/game/python.ts'
import {
  advise,
  careScript,
  mission,
  plantingScript,
  samplesFor,
  scriptFor,
} from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { parseFarm } from '../src/lib/saves.ts'
import { localLesson } from '../src/game/lesson.ts'
import { getAdvice } from '../src/game/gemini.server.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const samples = samplesFor('typescript')
const run = (code, farm = initial(), options = {}) =>
  compilePlan(runners, code, farm, { language: 'typescript', ...options })
const unlocked = () => ({
  ...initial(),
  ownedHarvesters: [...harvesterIds],
  deliveries: 2,
  served: ['bakery', 'grocer'],
  contract: null,
  balance: 20000,
})

for (const wide of [false, true]) {
  test((wide ? 'wide' : 'single') + ' partial harvest shares the last space with a faster field', () => {
    let farm = purchase(unlocked(), 0, 'field')
    if (wide) farm = purchase(purchase(farm, 0, 'wide'), 0, 'greenhouse')
    farm.stock.wheat = wide ? 20 : 23
    for (const field of farm.fields) {
      field.tool = 'harvester'
      field.last = 'entrance'
      field.rows = field.rows.map((row, i) => ({
        ...row,
        state: 'growing',
        crop: i % 2 ? 'carrot' : 'wheat',
        moisture: 60,
        readyDay: 2,
      }))
    }
    const programs = [
      {
        name: 'Four sections',
        fields: [0],
        language: 'python',
        code: [
          'for i in [1, 2, 0]:',
          '    tractor.move(field.rows[i])',
          'for i in range(4):',
          '    tractor.move(Direction.Right)',
          wide ? '    tractor.work_pair(field.rows[0])' : '    tractor.work()',
        ].join('\n'),
      },
      {
        name: 'Last crate',
        fields: [1],
        language: 'typescript',
        code: 'for (const d of tractor.route) { tractor.move(d); tractor.work(); }',
      },
    ]
    const steps = run('farm.wait(1)', farm, { programs })
    assert.ok(steps.every((step) => !step.error))
    const clips = timeline(farm, steps)
    const finish = clips.findIndex(({ step }) => step.state.harvests === 1)
    assert.ok(finish > 0 && finish < clips.length - 1)
    assert.equal(clips[finish].step.field, 1)
    const end = clips.at(-1).step.state
    assert.deepEqual(end, steps.at(-1).state)
    assert.equal(end.stock.wheat, farm.stock.wheat + 1)
    assert.equal(end.harvests, 1)
    assert.equal(end.fields[0].position, 4)
    assert.deepEqual(end.fields[0].rows[0].progress.sections, [0, 1, 2, 3])
    if (wide) assert.deepEqual(end.fields[0].rows[1].progress.sections, [0, 1, 2, 3])
    assert.equal(farm.fields[0].rows[0].progress, undefined)
    // Completing North's row really would overflow, so a new script must still be refused.
    const finishPass = wide ? 'tractor.workPair(field.rows[0])' : 'tractor.work()'
    assert.throws(() => run('tractor.move(Direction.Right); ' + finishPass, end), /Storage full/)
  })
}

for (const model of ['compact', 'heavy']) {
  test(model + ' tractors can run one mixed-language morning on three 12-row fields', () => {
    let farm = {
      ...unlocked(),
      balance: 60000,
      served: ['bakery', 'stand', 'grocer', 'bistro'],
      deliveries: 4,
    }
    for (const gear of ['silo', 'field', 'field']) farm = purchase(farm, 0, gear)
    const programs = ['python', 'typescript', 'python'].map((language, id) => {
      for (const item of ['expand', 'expand', 'expand', 'turbo']) farm = purchase(farm, id, item)
      farm = equipTractor(farm, id, model)
      return {
        name: 'Routine ' + id,
        language,
        fields: [id],
        code: samplesFor(language)['Daily routine'],
      }
    })
    const planted = run('farm.wait(1)', farm, { programs }).at(-1).state
    const morning = run('farm.wait(1)', planted, { programs, language: 'python' })
    const clips = timeline(planted, morning)
    const after = clips.at(-1).step.state
    assert.deepEqual(after, morning.at(-1).state)
    assert.equal(after.day, 3)
    assert.equal(after.stock.wheat, 36)
    assert.ok(morning.every((s) => !s.error))
    assert.deepEqual(
      after.fields.map((f) => f.minutes),
      Array(3).fill(model === 'heavy' ? 675 : 710),
    )
    const sown = model === 'heavy' ? 36 : 30
    assert.equal(after.balance, planted.balance - 36 * 16 - sown * 25)
    assert.equal(after.cashFlow.at(-1).seed, sown * 25)
    assert.equal(planted.stock.wheat, 0)
  })
}

test('one move and its adjacent work share a step, while a separated work call still counts', () => {
  const loop = 'for (const d of tractor.route) { tractor.move(d); tractor.work(); }'
  const code = 'tractor.driveToField(); ' + loop + ' for (let i=0; i<298; i++) print(i);'
  assert.equal(run(code).at(-1).message, '297')
  assert.throws(() => run(code + ' print(298);'), /300 commands/)
  const separated = loop.replace('tractor.work()', 'print(d); tractor.work()')
  const over = code.replace(loop, separated).replace('i<298', 'i<293')
  assert.throws(() => run(over), /300 commands/)
  assert.equal(run(over.replace('i<293', 'i<292')).at(-1).message, '291')
})

for (const language of ['python', 'typescript']) {
  const arrived = run('tractor.driveToField()').at(-1).state
  const execute = (code, farm = arrived) => run(code, farm, { language })

  const sowBy = language === 'python' ? 'sow_by' : 'sowBy'
  const yieldName = language === 'python' ? 'crates_per_row' : 'cratesPerRow'
  const absent = language === 'python' ? 'None' : 'null'
  const inspect = (crop) =>
    `print(farm.need(Crop.${crop}), farm.shortage(Crop.${crop}), farm.${sowBy}(Crop.${crop}), field.${yieldName})`

  test(language + ' forecasts mixed orders across fields without counting partly sown rows', () => {
    const farm = purchase(purchase(accept(unlocked(), 'bistro'), 0, 'field'), 1, 'greenhouse')
    farm.stock.wheat = 1
    farm.fields[0].rows[0] = {
      ...farm.fields[0].rows[0],
      state: 'ripe',
      crop: 'wheat',
      readyDay: 1,
      moisture: 50,
    }
    farm.fields[1].rows[0] = {
      ...farm.fields[1].rows[0],
      state: 'growing',
      crop: 'wheat',
      readyDay: 2,
      moisture: 50,
    }
    farm.fields[1].rows[1] = {
      ...farm.fields[1].rows[1],
      state: 'growing',
      crop: 'carrot',
      readyDay: 3,
      moisture: 50,
    }
    const before = structuredClone(farm)
    assert.equal(execute(inspect('Wheat'), farm)[0].message, '5 2 4 1')
    assert.equal(execute(inspect('Corn'), farm)[0].message, '0 0 ' + absent + ' 1')
    const example = samplesFor(language)['Check demand']
    const covered = { ...farm, stock: { ...farm.stock, wheat: 6, carrot: 4, corn: 0 } }
    assert.match(execute(example, covered)[0].message, /Enough crops/)
    assert.match(execute(example, { ...farm, contract: null })[0].message, /No active order/)
    const steps = execute(example, farm)
    assert.deepEqual(
      steps.map((s) => s.message),
      ['wheat 2 short, plant by day 4', 'carrot 2 short, plant by day 3'],
    )
    assert.deepEqual(steps.at(-1).state, before)
    const partial = interruptedPlanting(145)
    assert.equal(execute(inspect('Carrot'), partial)[0].message, '4 4 3 1')
  })

  test(language + ' scheduled forecasts follow dry delays and an expired order', () => {
    const farm = purchase(purchase(accept(unlocked(), 'supermarket'), 0, 'field'), 1, 'greenhouse')
    farm.fields[0].rows[0] = {
      ...farm.fields[0].rows[0],
      state: 'growing',
      crop: 'corn',
      readyDay: 4,
      moisture: 25,
    }
    const programs = [{ name: 'Forecast', fields: [1], language, code: inspect('Corn') }]
    const steps = run('farm.wait(4)', farm, { language, programs })
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message),
      ['5 4 1 2', '5 5 1 2', '5 5 1 2', '0 0 ' + absent + ' 2'],
    )
    assert.equal(steps.at(-1).state.missed, 1)
  })

  test(language + ' refreshes forecasts after delivery and validates crops without a buyer', () => {
    const farm = initial()
    farm.stock.wheat = 6
    const read = inspect('Wheat')
    const steps = execute([read, 'farm.deliver()', read].join('\n'), farm)
    assert.equal(steps[0].message, '0 0 2 1')
    assert.equal(steps.at(-1).message, '0 0 ' + absent + ' 1')
    for (const method of ['shortage', sowBy]) {
      assert.throws(() => execute(`farm.${method}("rye")`, unlocked()), /Choose Crop.Wheat/)
    }
  })

  function interruptedPlanting(balance) {
    const farm = purchase(accept(unlocked(), 'bistro'), 0, 'wide')
    farm.stock.wheat = 4
    farm.balance = balance + 65
    const prepared = execute(mission(farm, 0, language).code, farm).at(-1).state
    const drive = language === 'python' ? 'drive_to_field' : 'driveToField'
    const steps = execute(
      [
        'tractor.park()',
        'tractor.attach(Attachment.Seeder)',
        'tractor.' + drive + '()',
        'tractor.move(Direction.Right)',
        'tractor.work(field.rows[0], Crop.Carrot)',
        'tractor.move(Direction.Left)',
        'tractor.move(field.rows[1])',
        'tractor.move(Direction.Right)',
        'tractor.work(field.rows[1], Crop.Wheat)',
      ].join('\n'),
      prepared,
    )
    const saved = timeline(prepared, steps).at(-1).step.state
    assert.equal(saved.balance, balance)
    return parseFarm(
      JSON.stringify({
        name: 'Meadow',
        createdAt: 1,
        lastPlayedAt: 2,
        progress: { farm: saved, code: '', speed: 5, follow: true },
      }),
    ).progress.farm
  }

  test(
    language + ' resumes mismatched paid wide rows and delivers a mixed order on exact cash',
    () => {
      let farm = interruptedPlanting(145)
      const steps = execute(mission(farm, 0, language).code, farm)
      assert.ok(steps.every((step) => !step.error))
      farm = steps.at(-1).state
      assert.deepEqual(
        farm.fields[0].rows.map((r) => r.crop),
        ['carrot', 'wheat', 'carrot', 'carrot', 'carrot', 'wheat'],
      )
      assert.equal(farm.balance, 0)
      for (let turn = 0; turn < 10 && !canDeliver(farm); turn++) {
        farm = execute(mission(farm, 0, language).code, farm).at(-1).state
      }
      assert.ok(canDeliver(farm))
      assert.equal(execute(mission(farm, 0, language).code, farm).at(-1).state.deliveries, 3)
    },
  )

  test(language + ' reloads paid seeds at zero cash in hints, examples and daily runs', () => {
    const farm = interruptedPlanting(0)
    const examples = samplesFor(language)
    const programs = [
      {
        name: 'Morning',
        fields: [0],
        language,
        code: examples['Daily routine'],
      },
    ]
    const read = 'print(field.rows[0].seed == Crop.Carrot)'
    assert.match(execute(read, farm)[0].message, /^true$/i)
    for (const steps of [
      execute(mission(farm, 0, language).code, farm),
      execute(examples['Mixed planting'], farm),
      execute(examples['Plant wheat'], farm),
      run('farm.wait(1)', farm, { programs, language }),
    ]) {
      assert.ok(steps.every((s) => !s.error))
      const after = steps.at(-1).state
      assert.equal(after.balance, 0)
      assert.deepEqual(
        after.fields[0].rows.map((r) => r.crop),
        ['carrot', 'wheat', null, null, null, null],
      )
      assert.match(execute(read, after)[0].message, /^false$/i)
    }
  })

  test(
    language +
      ' resumes only the interrupted care task without clearing or fertilizing neighbouring rows',
    () => {
      for (const care of ['fertilize', 'clear']) {
        const start = { ...unlocked(), deliveries: 6, served: offers.slice(0, 6).map((o) => o.id) }
        const field = start.fields[0]
        field.tool = care === 'clear' ? 'cultivator' : 'sprayer'
        if (care === 'clear') {
          for (const row of field.rows)
            Object.assign(row, { state: 'ripe', crop: 'apple', readyDay: 1 })
        }
        const code = [
          language === 'python' ? 'tractor.drive_to_field()' : 'tractor.driveToField()',
          'tractor.move(Direction.Right)',
          'tractor.' + care + '(field.rows[0])',
        ].join('\n')
        const partial = execute(code, start).at(-1).state
        const goal = mission(partial, 0, language)
        assert.match(goal.title, /Finish/)
        const done = execute(goal.code, partial).at(-1).state
        const rows = done.fields[0].rows
        assert.equal(rows[0].progress, undefined)
        assert.equal(rows[0].crop, null)
        assert.equal(rows[0].fertility, care === 'clear' ? 60 : 100)
        assert.equal(done.balance, start.balance - (care === 'clear' ? 0 : 20))
        assert.deepEqual(rows.slice(1), field.rows.slice(1))
      }
    },
  )

  test(language + ' drills seasonal crops in one pass and resumes paid seed on bare soil', () => {
    const day = { ...unlocked(), day: 7, deliveries: 3, served: ['bakery', 'stand', 'grocer'] }
    const start = purchase(day, 0, 'drill')
    const steps = execute(plantingScript('oats', false, language, start.fields[0]), start)
    const grown = steps.at(-1).state.fields[0]
    assert.equal(grown.distance, 6 * 40)
    assert.ok(grown.rows.every((row) => row.crop === 'oats'))
    const partial = steps.find((s) => s.kind === 'work').state
    const next = execute('farm.wait(1)', partial).at(-1).state
    const code = scriptFor('tilled', 'wheat', false, language, true, true)
    const resumed = execute(code, next).at(-1).state
    assert.equal(resumed.balance, partial.balance - 96)
    assert.equal(resumed.fields[0].rows[0].crop, 'oats')
    assert.ok(resumed.fields[0].rows.slice(1).every((row) => row.state === 'soil'))
  })

  test(
    language + ' resumes only paid rows after a planting window closes and a save reloads',
    () => {
      const start = { ...unlocked(), day: 7, deliveries: 3, served: ['bakery', 'stand', 'grocer'] }
      const tilled = execute(samplesFor(language).Cultivate, start).at(-1).state
      const code = [
        'tractor.park()',
        'tractor.attach(Attachment.Seeder)',
        language === 'python' ? 'tractor.drive_to_field()' : 'tractor.driveToField()',
        'tractor.move(Direction.Right)',
        'tractor.work(field.rows[0], Crop.Oats)',
        'farm.wait(1)',
      ].join('\n')
      const partial = execute(code, tilled).at(-1).state
      const restored = parseFarm(
        JSON.stringify({
          name: 'Oats',
          createdAt: 1,
          lastPlayedAt: 2,
          progress: { farm: partial, code, speed: 5, follow: true },
        }),
      ).progress.farm
      assert.equal(restored.day, 8)
      const result = execute(
        scriptFor('tilled', 'wheat', false, language, false, true),
        restored,
      ).at(-1).state
      assert.equal(result.balance, partial.balance)
      assert.equal(result.fields[0].rows[0].crop, 'oats')
      assert.ok(result.fields[0].rows.slice(1).every((row) => row.state === 'tilled'))
    },
  )

  test(language + ' finishes a paid partial route in the last minutes without a contract', () => {
    const farm = interruptedPlanting(100)
    farm.contract = null
    const field = farm.fields[0]
    const travel = 2 * tractors[field.tractor].travel
    const entrance = { ...field, last: 0, position: 0, pendingSection: undefined }
    for (const [minutes, fromGarage] of [
      [routeMinutes(field), false],
      [routeMinutes(entrance) + travel, true],
    ]) {
      field.minutes = SHIFT_MINUTES - minutes
      const code = fromGarage
        ? mission(farm, 0, language).code
        : samplesFor(language)['Daily routine']
      const after = run(code, farm, { language, fromGarage }).at(-1).state
      assert.equal(after.fields[0].minutes, SHIFT_MINUTES)
      assert.equal(after.fields[0].rows[0].crop, 'carrot')
      assert.equal(after.fields[0].rows[1].progress.seed, 'wheat')
      assert.equal(after.balance, 100)
      assert.equal(mission(after, 0, language).title, 'Start the next shift')
    }
  })

  test(language + ' alternates explicit movement and work without finishing a row', () => {
    const starter =
      (language === 'python'
        ? 'if tractor.in_garage:\n    tractor.drive_to_field()'
        : 'if (tractor.inGarage) tractor.driveToField()') +
      '\ntractor.move(Direction.Right)\ntractor.work()'
    const farm = initial()
    const first = execute(starter, farm)
    assert.deepEqual(
      first.map((s) => s.kind),
      ['drive', 'move', 'work'],
    )
    const moved = first[1].state.fields[0]
    const worked = first[2].state.fields[0]
    assert.equal(moved.distance, 8)
    assert.deepEqual(moved.rows, farm.fields[0].rows)
    assert.equal(worked.distance, moved.distance)
    assert.equal(worked.minutes, moved.minutes)
    assert.equal(worked.rows[0].state, 'soil')
    assert.deepEqual(worked.rows[0].progress.sections, [0])
    assert.equal(worked.position, 1)
    assert.deepEqual(
      timeline(farm, first).map((c) => c.step.kind),
      ['drive', 'work'],
    )
    assert.throws(() => execute('tractor.work()', first[2].state), /Move left or right/)
    const again = execute(starter, first[2].state).at(-1).state
    assert.deepEqual(again.fields[0].rows[0].progress.sections, [0, 1])
    const finished = execute(samplesFor(language).Cultivate, again).at(-1).state
    assert.equal(finished.fields[0].distance, 240)
    assert.ok(finished.fields[0].rows.every((r) => r.state === 'tilled'))
    const can = language === 'python' ? 'can_work' : 'canWork'
    assert.match(execute('print(tractor.' + can + '(field.rows[1]))', again)[0].message, /^false$/i)
    assert.throws(() => execute('tractor.work(field.rows[1])', again), /tractor\.move/)
    const next = execute(
      'tractor.move(Direction.Down)\ntractor.move(Direction.Right)\ntractor.work(tractor.row)',
      again,
    )
    assert.deepEqual(
      next.map((s) => [s.kind, s.line]),
      [
        ['move', 1],
        ['move', 2],
        ['work', 3],
      ],
    )
    assert.deepEqual(next.at(-1).state.fields[0].rows[1].progress.sections, [2])
  })

  test(
    language + ' delivers the bakery order from the starter and the next scripts',
    () => {
      let farm = execute(samplesFor(language)['Whole field'], initial()).at(-1).state
      assert.equal(mission(farm, 0, language).stage, 'tilled')
      for (let i = 0; i < 4; i++) {
        const job = mission(farm, 0, language)
        const steps = run(job.code, farm, { language, fromGarage: true })
        const clips = timeline(farm, steps)
        assert.ok(
          steps.every((s) => !s.error),
          job.title,
        )
        farm = clips.at(-1).step.state
      }
      assert.equal(farm.day, 2)
      assert.equal(farm.deliveries, 1)
      assert.equal(farm.balance, 1900)
    },
  )

  test(language + ' schedules resume after one cultivated row and deliver on day three', () => {
    const firstRow = language === 'python'
      ? 'tractor.drive_to_field()\nfor d in tractor.route:\n    tractor.move(d)\n    tractor.work()'
      : 'tractor.driveToField()\nfor (const d of tractor.route) { tractor.move(d); tractor.work() }'
    const farm = execute(firstRow, initial()).at(-1).state
    const code = samplesFor(language)['Daily routine']
    const programs = [{ name: 'Morning', fields: [0], language, code }]
    const steps = run('farm.wait(2)', farm, { programs, language })
    assert.deepEqual(
      steps.filter((s) => s.error).map((s) => s.message),
      [],
    )
    const after = timeline(farm, steps).at(-1).step.state
    assert.deepEqual(after, steps.at(-1).state)
    assert.equal(after.deliveries, 1)
    assert.equal(after.missed, 0)
  })

  test(language + ' movement requires departure, including selecting row zero', () => {
    for (const target of ['Direction.Right', 'Direction.Down', 'field.rows[0]'])
      assert.throws(() => execute('tractor.move(' + target + ')', initial()), /drive_to_field/)
  })

  test(language + ' row edges stay fixed and tile follows the crossing in either direction', () => {
    const empty = absent.toLowerCase()
    const inspect =
      'print(tractor.position.isRowStart, tractor.position.isRowEnd, tractor.position.isFirstRow, tractor.position.isLastRow, tractor.position.tile)'
    const steps = execute(
      [
        inspect,
        'tractor.move(Direction.Right)',
        inspect,
        'tractor.work()',
        inspect,
        'tractor.move(Direction.Left)',
        inspect,
        'tractor.move(field.rows[5])',
        inspect,
        'tractor.move(Direction.Right)\n'.repeat(5),
        inspect,
        'tractor.move(Direction.Up)',
        inspect,
        'tractor.move(Direction.Left)',
        'tractor.work()',
        inspect,
        'tractor.park()',
        inspect,
      ].join('\n'),
    )
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message.toLowerCase()),
      [
        'true false true false ' + empty,
        'false false true false r1 c1',
        'false false true false r1 c1',
        'true false true false r1 c1',
        'true false false true ' + empty,
        'false true false true r6 c5',
        'false true false false ' + empty,
        'false false false false r5 c5',
        'false false false false ' + empty,
      ],
    )
  })

  test(language + ' reads coordinates and field dimensions at the time of each snapshot', () => {
    const declare = language === 'python' ? '' : 'const '
    const steps = execute(
      [
        declare + 'start = tractor.position',
        declare + 'size = field.size',
        'farm.expand()',
        'tractor.move(field.rows[5])',
        'tractor.move(Direction.Right)',
        'tractor.move(Direction.Right)',
        'print(start.row, start.column, size.rows, size.columns, size.tiles)',
        'print(tractor.position.row, tractor.position.column, tractor.position.tile)',
        'print(field.size.rows, field.size.columns, field.size.tiles)',
        'print(tractor.position.isLastRow)',
        'tractor.move(field.rows[field.size.rows - 1])',
        'print(tractor.position.row, tractor.position.column, tractor.position.isLastRow)',
        'tractor.park()',
        'print(tractor.position.row, tractor.position.column)',
      ].join('\n'),
      { ...arrived, balance: 20000 },
    )
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message.toLowerCase()),
      [
        '0 0 6 5 30',
        '5 2 r6 c2',
        '8 5 40',
        'false',
        '7 2 true',
        (absent + ' ' + absent).toLowerCase(),
      ],
    )
  })

  test(language + ' prints the current grid line even when crossing a tile to the left', () => {
    const steps = execute(
      [
        'print(tractor.position)',
        'tractor.move(Direction.Right)\n'.repeat(3),
        'print(tractor.position)',
        'tractor.move(Direction.Down)',
        'print(tractor.position)',
        'tractor.move(Direction.Left)',
        'print(tractor.position, tractor.position.tile)',
        'tractor.park()',
        'print(tractor.position)',
      ].join('\n'),
    )
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message),
      ['R1 C0', 'R1 C3', 'R2 C3', 'R2 C2 R2 C3', 'Garage'],
    )
  })

  test(language + ' positions still compare, calculate and save as numeric columns', () => {
    const declare = language === 'python' ? '' : 'const '
    const steps = execute(
      [
        declare + 'start = tractor.position',
        'tractor.move(Direction.Right)',
        declare + 'end = tractor.position',
        'memory.set("column", tractor.position)',
        'print(tractor.position, tractor.position + 1, memory.get("column"))',
        'print(field.sections - end, 1 + end, 8 * end, end - start, start < end)',
      ].join('\n'),
    )
    assert.equal(steps.at(-2).message, 'R1 C1 2 1')
    assert.equal(steps.at(-1).message.toLowerCase(), '4 2 8 1 true')
    assert.equal(steps.at(-1).state.memory.column, 1)
  })

  test(language + ' Back and forth steps down once between alternating passes', () => {
    const steps = execute(samplesFor(language)['Back and forth'], initial())
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message),
      ['R1 C5', 'R2 C1', 'R3 C5', 'R4 C1', 'R5 C5', 'R6 C1'],
    )
    const moves = steps.filter((s) => s.kind === 'move').map((s) => s.value)
    const right = Array(5).fill('right')
    const left = Array(5).fill('left')
    const pair = [...right, 'down', ...left]
    assert.deepEqual(moves, [...pair, 'down', ...pair, 'down', ...pair])
    assert.ok(steps.at(-1).state.fields[0].rows.every((row) => row.state === 'tilled'))
  })

  test(language + ' gaps and reversals only count each crossed section once', () => {
    const steps = execute(
      [
        'tractor.move("right")',
        'tractor.move("right")',
        'tractor.work()',
        'tractor.move("left")',
        'tractor.work()',
        'print(tractor.position.column, tractor.row.completed)',
      ].join('\n'),
    )
    assert.equal(steps.at(-1).message, '1 1')
    assert.deepEqual(steps.at(-1).state.fields[0].rows[0].progress.sections, [1])
  })

  test(language + ' directional moves respect edges, live position and raised tools', () => {
    const steps = execute(
      [
        'tractor.move("right")',
        'tractor.move(Direction.Down)',
        'tractor.move(Direction.Left)',
        'tractor.move("up")',
        'tractor.move(field.rows[5])',
        'tractor.move(tractor.row)',
        'print(tractor.row.index)',
      ].join('\n'),
    )
    assert.deepEqual(
      steps.map((s) => s.state.fields[0].last),
      [0, 1, 1, 0, 5, 5],
    )
    assert.equal(steps.at(-1).message, '5')
    const after = steps.at(-1).state
    assert.deepEqual(after.fields[0].rows, initial().fields[0].rows)
    assert.equal(after.fields[0].fuel, 59.2)
    assert.equal(after.fields[0].distance, 16)
    assert.throws(() => execute('tractor.move("down")', after), /outside/)
    assert.throws(() => execute('tractor.move(Direction.Up)'), /outside/)
    assert.throws(() => execute('tractor.move("left")'), /left end/)
    assert.throws(() => execute('tractor.move("right")\n'.repeat(6)), /right end/)
    assert.throws(() => execute('tractor.move("north")'), /Direction/)
  })
}

test('the example libraries plan the same farm actions in both languages', () => {
  const python = samplesFor('python')
  assert.deepEqual(Object.keys(samples), Object.keys(python))
  const wide = purchase(unlocked(), 0, 'wide')
  const tilled = run(samples.Cultivate, wide).at(-1).state
  const planted = run(samples['Plant corn'], tilled).at(-1).state
  const dry = run('farm.wait(2)', purchase(planted, 0, 'sensor')).at(-1).state
  const ripe = run(samples['Water corn'] + '\nfarm.wait()', dry).at(-1).state
  const inputs = {
    'Plant wheat': tilled,
    'Plant carrots': tilled,
    'Plant corn': tilled,
    'Mixed planting': tilled,
    'Wide passes': wide,
    'Direct drill': purchase(unlocked(), 0, 'drill'),
    'Water corn': dry,
    'Sensor check': dry,
    Harvest: ripe,
  }
  for (const [name, script] of Object.entries(samples)) {
    const farm = inputs[name] ?? initial()
    const steps = run(script, farm)
    const expected = run(python[name], farm, { language: 'python' })
    assert.deepEqual(
      steps.map(({ line, ...action }) => action),
      expected.map(({ line, ...action }) => action),
      name,
    )
    assert.ok(
      steps.every((s) => s.line > 0 && s.line <= script.split('\n').length),
      name,
    )
  }
})

test('TypeScript next scripts complete the first three orders, including mixed wide passes', () => {
  let farm = initial()
  for (const id of ['bakery', 'grocer', 'bistro']) {
    if (id === 'grocer') farm = buyHarvester(farm, 'carrot')
    if (!farm.contract) farm = accept(farm, id)
    if (id === 'bistro') farm = purchase(farm, 0, 'wide')
    for (let turn = 0; turn < 18 && !canDeliver(farm); turn++) {
      const job = mission(farm, 0, 'typescript')
      farm = run(job.code, farm).at(-1).state
    }
    assert.ok(canDeliver(farm), id)
    farm = run(mission(farm, 0, 'typescript').code, farm).at(-1).state
  }
  assert.deepEqual(farm.served, ['bakery', 'grocer', 'bistro'])
  assert.equal(farm.missed, 0)
})

test('typed functions read live rows and report original lines in playback and errors', () => {
  const steps = run(
    [
      'type Row = { index: number, state: string };',
      'function seed(row: Row): void {',
      '  tractor.driveToField(); for (const d of tractor.route) { tractor.move(d); tractor.cultivate(row); }',
      '  tractor.park(); tractor.attach(Attachment.Seeder); tractor.driveToField();',
      '  for (const d of tractor.route) { tractor.move(d); tractor.plant(row); }',
      '  console.log(row.crop, row.state, row.readyDay);',
      '}',
      'seed(field.rows[0]);',
    ].join('\n'),
  )
  assert.deepEqual(
    steps.map((s) => s.line),
    [...Array(11).fill(3), 4, 4, 4, ...Array(10).fill(5), 6],
  )
  assert.equal(steps.at(-1).message, 'wheat growing 2')
  assert.throws(
    () => run('const x: number = 1;\nif (field.rows[x].moisture) print(x)'),
    /Line 2 .*sensor/,
  )
  assert.throws(() => run('const x = 1;\nconst y = ;'), /Line 2 .*TypeScript/)
  assert.throws(() => run('tractor.work(3)'), /Line 1 .*field.rows/)
  assert.throws(() => run('farm.wait(1.5)'), /Line 1 .*between 1 and 30/)
  assert.throws(() => run('for(let i = 0; i < 301; i++) print(i)'), /300 commands/)
  assert.throws(() => run('import x from "x"'), /without imports/)
  assert.throws(() => run('await farm.wait()'), /synchronous/)
  assert.equal(
    run('console.log(typeof fetch, typeof document, typeof postMessage)')[0].message,
    'undefined undefined undefined',
  )
})

test('TypeScript recursion reports the script line and leaves the runtime usable', () => {
  const code = 'function recurse() { recurse(); } recurse();'
  assert.throws(() => run(code), /Line 1 .*stack overflow/i)
  const programs = [{ name: 'Recursive', fields: [0], language: 'typescript', code }]
  const steps = run('farm.wait(); console.log(farm.day);', initial(), { programs })
  assert.match(steps[1].message, /Line 1 .*stack overflow/i)
  assert.equal(steps.at(-1).message, '2')
  assert.equal(run('console.log(42);')[0].message, '42')
})

test('Python and TypeScript can each advance a mixed schedule with independent scopes', () => {
  const farm = purchase(unlocked(), 0, 'field')
  const programs = [
    { name: 'Legacy', fields: [0], code: 'x = 1\nprint(field.index, farm.day, x)' },
    {
      name: 'Typed',
      fields: [1],
      language: 'typescript',
      code: 'const x = 2; console.log(field.index, farm.day, x);',
    },
  ]
  for (const [language, code] of [
    ['python', 'x = 3\nfarm.wait(2)\nprint(field.index, x)'],
    ['typescript', 'const x = 3;\nfarm.wait(2);\nconsole.log(field.index, x);'],
  ]) {
    const steps = run(code, farm, { language, fieldId: 1, programs })
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message),
      ['0 2 1', '1 2 2', '0 3 1', '1 3 2', '1 3'],
    )
    assert.deepEqual(
      steps.filter((s) => !s.program).map((s) => s.line),
      [2, 2, 3],
    )
  }
})

test('a failed TypeScript schedule rolls back only its own passes and cannot advance time', () => {
  const farm = purchase(unlocked(), 0, 'field')
  assert.throws(() => prepare('farm . wait()', true, 'typescript'), /Daily scripts/)
  assert.doesNotThrow(() =>
    prepare('// farm.wait()\nconsole.log("farm.wait()")', true, 'typescript'),
  )
  for (const [failure, message] of [
    ['console.log(field.rows[0].moisture)', /Line 2 .*sensor/],
    ['const {wait} = farm; wait()', /Line 2 .*Daily scripts/],
  ]) {
    const programs = [
      {
        name: 'Typed',
        fields: [0],
        language: 'typescript',
        code:
          'tractor.driveToField(); for (const d of tractor.route) {tractor.move(d); tractor.cultivate(tractor.row)} tractor.park(); tractor.attach(Attachment.Seeder); tractor.driveToField(); for (const d of tractor.route) {tractor.move(d); tractor.plant(tractor.row)}\n' +
          failure,
      },
      {
        name: 'Legacy',
        fields: [1],
        code: 'tractor.drive_to_field()\nfor d in tractor.route:\n    tractor.move(d)\n    tractor.cultivate(tractor.row)\ntractor.park()\ntractor.attach(Attachment.Seeder)\ntractor.drive_to_field()\nfor d in tractor.route:\n    tractor.move(d)\n    tractor.plant(tractor.row)',
      },
    ]
    const steps = run('farm.wait()', farm, { programs })
    assert.match(steps[1].message, message)
    const state = steps.at(-1).state
    assert.deepEqual(
      state.fields.map((f) => f.rows[0].state),
      ['soil', 'growing'],
    )
    assert.equal(state.balance, farm.balance - 25)
    assert.equal(state.day, 2)
  }
})

test('TypeScript hints and tutor examples stay in the selected language', async () => {
  const code = samples['Debug skipped rows']
  const farm = run(code).at(-1).state
  const local = advise(farm, code, '', 0, 'typescript')
  assert.match(local.note, /2, 4, 6/)
  assert.deepEqual(
    run(local.code, farm)
      .filter((s) => s.kind === 'work' && s.section === 0)
      .map((s) => s.value),
    ['1', '3', '5'],
  )
  const input = {
    code,
    language: 'typescript',
    image: '',
    report: JSON.stringify({ rows: farm.fields[0].rows }),
  }
  const lesson = localLesson(farm, 0, 'typescript', code, '')
  assert.deepEqual(lesson.rows, [2, 4, 6])
  assert.match(code.split('\n')[lesson.line - 1], /continue/)
  await getAdvice(input, 'test', 'example', async (_, options) => {
    const prompt = JSON.parse(options.body).systemInstruction.parts[0].text
    assert.match(prompt, /TypeScript/)
    assert.match(prompt, /tractor\.canWork/)
    assert.ok(prompt.includes(samples.Cultivate))
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(lesson) }] } }],
    })
  })
})

test('editor suggestions match the farm API for the selected language', () => {
  const doc = 'if (tractor.ca'
  const context = new CompletionContext(EditorState.create({ doc }), doc.length, false)
  for (const [language, name] of [
    ['python', 'can_work'],
    ['typescript', 'canWork'],
  ]) {
    const row = new CompletionContext(EditorState.create({ doc: 'row.se' }), 6, false)
    assert.ok(farmCompletions(language)(row).options.some((o) => o.label === 'seed'))
    const result = farmCompletions(language)(context)
    assert.equal(result.from, doc.indexOf('ca'))
    const method = result.options.find((o) => o.label === name)
    assert.equal(method.detail, '(row, Crop.Wheat)')
    assert.match(method.info, /before a pass/)
  }
})

test('TypeScript sees model-specific timing, refill costs and usable wide gear', () => {
  const wide = purchase(accept(unlocked(), 'bakery'), 0, 'wide')
  wide.fields[0].fuel = 3
  const inspect =
    'console.log(tractor.model, tractor.fuel, tractor.fuelPerPass, tractor.attachMinutes, tractor.passMinutes, field.wide)'
  const compact = equipTractor(wide, 0, 'compact')
  assert.equal(run(inspect, compact)[0].message, 'C65 3 1 2 30 false')
  assert.doesNotMatch(mission(compact, 0, 'typescript').code, /workPair/)
  const heavy = equipTractor(wide, 0, 'heavy')
  assert.equal(run(inspect, heavy)[0].message, 'H180 3 4 5 36 true')
  const steps = run(mission(heavy, 0, 'typescript').code, heavy)
  assert.equal(steps.filter((s) => s.kind === 'work').length, 15)
  assert.equal(steps.at(-1).state.fields[0].fuel, 48)
})

test('TypeScript supports named values and completion for strict comparisons', () => {
  const doc = 'if (row.state === So'
  const result = gameCompletions(
    new CompletionContext(EditorState.create({ doc }), doc.length, false),
  )
  assert.deepEqual(
    result.options.map((option) => option.label),
    ['RowState.Soil'],
  )
  const steps = run(`farm.buy(Gear.Sensor);
    const row = field.rows[0];
    if (tractor.model === TractorModel.A84 && row.state === RowState.Soil) {
      tractor.driveToField();
      for (const d of tractor.route) { tractor.move(d); tractor.cultivate(row); }
      tractor.park();
      tractor.attach(Attachment.Seeder);
      tractor.driveToField();
      for (const d of tractor.route) { tractor.move(d); tractor.plant(row, Crop.Wheat); }
      console.log(tractor.tool === Attachment.Seeder, row.crop, field.sensor);
    }`)
  assert.equal(steps.at(-1).message, 'true wheat true')
  assert.throws(() => run('Attachment.Seeder = Attachment.Sprayer'), /read.only/i)
})

test('TypeScript and Python share the same explicit trip and garage constraints', () => {
  assert.throws(() => run('tractor.work(field.rows[0])'), /driveToField/)
  const arrived = run('tractor.driveToField();', initial()).at(-1).state
  assert.throws(() => run('tractor.attach(Attachment.Seeder)', arrived), /park/)
  assert.throws(() => run('tractor.harvest(field.rows[0])', arrived), /park/)
  const parked = run('assert tractor.in_field\ntractor.park()', arrived, { language: 'python' }).at(
    -1,
  ).state
  const steps = run(
    'console.log(tractor.inGarage, tractor.inField, tractor.travelMinutes, tractor.changeMinutes)',
    parked,
  )
  assert.equal(steps[0].message, 'true false 8 4')
})

for (const language of ['python', 'typescript']) {
  const ts = language === 'typescript'
  const check = ts ? 'canAccept' : 'can_accept'
  const rotate = samplesFor(language)['Rotate wheat buyers']
  const execute = (code, farm) => run(code, farm, { language })

  test(language + ' tracks shared reservations after accepting, selling and renewing', () => {
    const farm = unlocked()
    farm.stock.wheat = 9
    const before = structuredClone(farm)
    const inspect = 'print(farm.surplus(Crop.Wheat))'
    const steps = execute(
      [inspect, 'farm.accept(Buyer.Bakery)', inspect, 'farm.sell(Crop.Wheat, 4)', inspect].join(
        '\n',
      ),
      farm,
    )
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message),
      ['9', '3', '0'],
    )
    assert.equal(steps.at(-1).state.stock.wheat, 5)
    assert.deepEqual(farm, before)
    const recurring = accept(unlocked(), 'supermarket')
    recurring.stock = { wheat: 0, carrot: 12, corn: 5 }
    const renewed = execute('farm.deliver()\nprint(farm.surplus(Crop.Carrot))', recurring)
    assert.equal(renewed.at(-1).message, '2')
  })

  test(language + ' matches Storage prices and rejects invalid offsets and crops', () => {
    const farm = initial()
    const before = structuredClone(farm)
    const { days } = priceOutlook('wheat', farm.day)
    const code = [
      'print(farm.price(Crop.Wheat))',
      ...days.map((_, i) => `print(farm.price(Crop.Wheat, ${i}))`),
    ].join('\n')
    assert.deepEqual(
      execute(code, farm).map((s) => Number(s.message)),
      [days[0].price, ...days.map((d) => d.price)],
    )
    for (const arg of ['-1', '7', '1.5', '"1"', ts ? 'true' : 'True', ts ? 'null' : 'None']) {
      assert.throws(
        () => execute(`farm.price(Crop.Wheat, ${arg})`, farm),
        /whole number from 0 to 6/,
      )
    }
    for (const method of ['price', 'surplus']) {
      assert.throws(() => execute(`farm.${method}("rye")`, farm), /Choose Crop/)
    }
    assert.deepEqual(farm, before)
  })

  test(
    language + ' scheduled surplus example sells once across fields at the morning price',
    () => {
      const farm = purchase(accept(unlocked(), 'bakery'), 0, 'field')
      farm.stock.wheat = 10
      const before = structuredClone(farm)
      const code = samplesFor(language)['Sell surplus']
      const programs = [{ name: 'Sell', fields: [0, 1], language, code }]
      const steps = run('farm.wait(1)', farm, { language, programs })
      assert.ok(steps.every((s) => !s.error))
      assert.equal(steps.filter((s) => s.kind === 'sell').length, 1)
      assert.deepEqual(
        steps.filter((s) => s.kind === 'print').map((s) => s.message),
        ['Surplus 4', 'Surplus 0'],
      )
      const after = steps.at(-1).state
      assert.equal(after.stock.wheat, 6)
      assert.equal(after.balance, farm.balance + 4 * priceOutlook('wheat', farm.day).days[1].price)
      assert.deepEqual(farm, before)
    },
  )

  test(language + ' rotates scheduled buyers only when their pickup windows reopen', () => {
    const farm = initial()
    farm.stock.wheat = 10
    const programs = [{ name: 'Rotate', fields: [0], language, code: rotate }]
    const steps = run('farm.wait(3)', farm, { language, programs })
    assert.deepEqual(
      steps.filter((s) => s.kind === 'accept').map((s) => [s.state.day, s.state.contract]),
      [
        [2, { id: 'stand', due: 3 }],
        [4, { id: 'bakery', due: 6 }],
      ],
    )
    assert.equal(steps.at(-1).state.deliveries, 2)
    const missed = execute('farm.wait(3)\n' + rotate, initial()).at(-1).state
    assert.equal(missed.missed, 1)
    assert.equal(missed.contract.id, 'stand')
  })

  test(
    language + ' rechecks eligibility and rejects stale choices without replacing orders',
    () => {
      const farm = { ...initial(), contract: null }
      const stale = ts
        ? 'const open = farm.canAccept(Buyer.Bakery); farm.accept(Buyer.Stand); if (open) farm.accept(Buyer.Bakery);'
        : 'open_now = farm.can_accept(Buyer.Bakery)\nfarm.accept(Buyer.Stand)\nif open_now:\n    farm.accept(Buyer.Bakery)'
      assert.throws(() => execute(stale, farm), /active contract/)
      assert.equal(farm.contract, null)
      assert.throws(() => execute('farm.accept(Buyer.Grocer)', farm), /unlock/)
      assert.throws(() => execute('farm.accept("missing")', farm), /Unknown contract/)
      const locked = execute('print(farm.' + check + '(Buyer.Grocer))', farm)
      assert.equal(locked[0].message.toLowerCase(), 'false')
      const recurring = unlocked()
      recurring.stock = { ...recurring.stock, carrot: 5, corn: 5 }
      const steps = execute(
        'farm.accept(Buyer.Supermarket)\n' + rotate + '\nprint(farm.buyer)',
        recurring,
      )
      assert.equal(steps.at(-1).message, 'supermarket')
      assert.equal(steps.at(-1).state.contract.due, 7)
    },
  )

  test(language + ' rolls back failed morning acceptance and respects the command budget', () => {
    const farm = purchase(unlocked(), 0, 'field')
    const programs = [
      { name: 'Fails', fields: [0], language, code: 'farm.accept(Buyer.Stand)\nfarm.deliver()' },
      { name: 'Next', fields: [1], language, code: rotate },
    ]
    const steps = run('farm.wait()', farm, { language, programs })
    assert.equal(steps[1].error, true)
    assert.deepEqual(
      steps.map((s) => s.kind),
      ['wait', 'notice', 'accept'],
    )
    assert.equal(steps.at(-1).state.contract.id, 'bakery')
    const fill = ts ? 'for (let i=0;i<300;i++) print(i);' : 'for i in range(300):\n    print(i)'
    assert.throws(() => execute(fill + '\nfarm.accept(Buyer.Stand)', farm), /300 commands/)
    assert.equal(farm.contract, null)
  })
}

test('scheduled acceptance joins tractor timelines before the second field reads the buyer', () => {
  const farm = purchase(unlocked(), 0, 'field')
  const programs = [
    { name: 'First', fields: [0], code: 'tractor.drive_to_field()\nfarm.accept(Buyer.Stand)' },
    {
      name: 'Second',
      fields: [1],
      language: 'typescript',
      code: 'if (farm.canAccept(Buyer.Bakery)) farm.accept(Buyer.Bakery); print(farm.buyer);',
    },
  ]
  const clips = timeline(farm, run('farm.wait()', farm, { programs }))
  const [, drive, order, read] = clips
  assert.equal(order.step.kind, 'accept')
  assert.equal(order.start, drive.end)
  assert.equal(read.start, order.end)
  assert.equal(read.step.message, 'stand')
})

test('buyer hints cover both languages and every market offer', () => {
  for (const doc of ['farm.canAccept(', 'farm.can_accept(', 'farm.accept(', 'farm.buyer === ']) {
    const result = gameCompletions(
      new CompletionContext(EditorState.create({ doc }), doc.length, false),
    )
    assert.deepEqual(
      result.options.map((o) => o.label.slice(6).toLowerCase()),
      offers.map((o) => o.id),
    )
  }
})

test('both runtimes use the same planting rules, care passes and crop data', () => {
  const farm = unlocked()
  farm.served.push('bistro', 'stand', 'grain', 'cooperative')
  farm.deliveries = 6
  const ready = purchase(farm, 0, 'greenhouse')
  const steps = run(
    `const r = field.rows[0];
    console.log(weather.season, weather.seasonDay, weather.year, r.soil);
    tractor.driveToField();
    for (const d of tractor.route) { tractor.move(d); tractor.cultivate(r); }
    tractor.park();
    tractor.attach(Attachment.Seeder);
    tractor.driveToField();
    if (farm.canPlant(Crop.SugarBeet)) for (const d of tractor.route) { tractor.move(d); tractor.plant(r, Crop.SugarBeet); }
    tractor.park();
    tractor.attach(Attachment.Sprayer);
    tractor.driveToField();
    for (const d of tractor.route) { tractor.move(d); tractor.fertilize(r); }
    if (r.weeds) for (const d of tractor.route) { tractor.move(d); tractor.weed(r); }
    console.log(r.crates, r.fertility);`,
    ready,
  )
  const py = run(
    `r = field.rows[0]
print(weather.season, weather.season_day, weather.year, r.soil)
tractor.drive_to_field()
for d in tractor.route:
    tractor.move(d)
    tractor.cultivate(r)
tractor.park()
tractor.attach(Attachment.Seeder)
tractor.drive_to_field()
if farm.can_plant(Crop.SugarBeet):
    for d in tractor.route:
        tractor.move(d)
        tractor.plant(r, Crop.SugarBeet)
tractor.park()
tractor.attach(Attachment.Sprayer)
tractor.drive_to_field()
for d in tractor.route:
    tractor.move(d)
    tractor.fertilize(r)
if r.weeds:
    for d in tractor.route:
        tractor.move(d)
        tractor.weed(r)
print(r.crates, r.fertility)`,
    ready,
    { language: 'python' },
  )
  assert.equal(steps.at(-1).state.fields[0].rows[0].crop, 'sugar_beet')
  assert.deepEqual(
    steps.map((s) => s.message),
    py.map((s) => s.message),
  )
  assert.deepEqual(steps.at(-1).state, py.at(-1).state)
})

test('each plant example can follow the daily tractor script in the same editor', () => {
  const farm = unlocked()
  farm.served.push('stand')
  farm.deliveries++
  for (const language of ['python', 'typescript']) {
    const all = samplesFor(language)
    const source = all['Daily routine'] + '\n' + all['Run flour mill']
    const result = run(source, farm, { language }).at(-1).state
    assert.ok(result.fields[0].rows.every((r) => r.crop === 'wheat'))
    assert.ok(result.plants.flour)
  }
})

test('the crop planner keeps cultivation when the next attachment needs a fresh shift', () => {
  for (const language of ['python', 'typescript']) {
    const farm = initial()
    farm.fields[0].minutes = 496
    const code = plantingScript('wheat', false, language)
    const end = run(code, farm, { language }).at(-1).state
    assert.ok(end.fields[0].rows.every((r) => r.state === 'tilled'))
    const next = run('farm.wait()\n' + code, end, { language }).at(-1).state
    assert.ok(next.fields[0].rows.every((r) => r.crop === 'wheat'))
  }
})

for (const language of ['python', 'typescript']) {
  test(
    language + ' crop planner can finish the last paid section just before the shift ends',
    () => {
      for (const planting of [false, true]) {
        const farm = initial()
        const field = farm.fields[0]
        Object.assign(field, {
          last: 0,
          position: 4,
          distance: 32,
          tool: planting ? 'seeder' : 'cultivator',
        })
        field.rows[0].state = planting ? 'tilled' : 'soil'
        field.rows[0].progress = { sections: [0, 1, 2, 3], ...(planting && { seed: 'wheat' }) }
        const code = plantingScript('wheat', false, language, field)
        field.minutes = SHIFT_MINUTES - routeMinutes(field) + 1
        assert.equal(run(code, farm, { language }).length, 0)
        field.minutes--
        const end = run(code, farm, { language }).at(-1)?.state
        assert.ok(end)
        assert.equal(end.fields[0].minutes, SHIFT_MINUTES)
        assert.equal(end.fields[0].rows[0].state, planting ? 'growing' : 'tilled')
        assert.equal(end.balance, farm.balance)
      }
    },
  )
  test(language + ' suggests funding interrupted fertilizer when a new shift cannot help', () => {
    const farm = initial()
    farm.balance = 30
    farm.stock.wheat = 1
    for (const row of farm.fields[0].rows) row.progress = { sections: [0], care: 'fertilize' }
    const goal = mission(farm, 0, language)
    assert.equal(goal.action, 'stock')
    assert.match(goal.description, /fertiliz/i)
    farm.balance = 45
    assert.equal(mission(farm, 0, language).title, 'Finish fertilizing')
  })
  test(language + ' care waits to change tools until a pass fits in this shift', () => {
    const farm = initial()
    const field = farm.fields[0]
    Object.assign(field, { tool: 'seeder', last: 0, position: 0, minutes: SHIFT_MINUTES - 25 })
    for (const care of ['fertilize', 'weed', 'clear']) {
      if (care !== 'fertilize')
        Object.assign(field.rows[0], { state: 'growing', crop: 'grape', weeds: true, readyDay: 6 })
      assert.deepEqual(run(careScript(care, language), farm, { language }), [])
    }
  })
  test(language + ' a pending section can be worked even if a new route no longer fits', () => {
    const drive = language === 'python' ? 'tractor.drive_to_field()' : 'tractor.driveToField()'
    const farm = run(drive + '\ntractor.move(Direction.Right)', initial(), { language }).at(
      -1,
    ).state
    farm.fields[0].minutes = SHIFT_MINUTES - 20
    const check = language === 'python' ? 'tractor.can_work()' : 'tractor.canWork()'
    const steps = run('print(' + check + ')\ntractor.work()', farm, { language })
    assert.match(steps[0].message, /^false$/i)
    assert.deepEqual(steps.at(-1).state.fields[0].rows[0].progress.sections, [0])
    const plan = run(samplesFor(language).Cultivate, farm, { language })
    assert.ok(plan.every((s) => s.kind !== 'work'))
    assert.match(plan.at(-1).message, /18:00/)
  })
  test(language + ' care checks the route from the tractor position before crossing a row', () => {
    const farm = initial()
    const field = farm.fields[0]
    Object.assign(field, { tool: 'sprayer', last: 0, position: 2, minutes: SHIFT_MINUTES - 40 })
    assert.ok(routeMinutes(field) > 40)
    const code = careScript('fertilize', language)
    const steps = run(code, farm, { language })
    assert.ok(steps.every((s) => s.kind !== 'work' && !s.error))
    field.rows[0].progress = { sections: [0, 1], care: 'fertilize' }
    assert.ok(routeMinutes(field) < 40)
    const resumed = run(code, farm, { language }).at(-1).state
    assert.equal(resumed.fields[0].rows[0].fertility, 100)
    assert.equal(resumed.balance, farm.balance - 20)
    Object.assign(field, { tool: 'cultivator', minutes: SHIFT_MINUTES - 3 })
    assert.equal(run(code, farm, { language }).length, 0)
  })
}

test('memory commits at playback boundaries and round trips data between languages', () => {
  const start = initial()
  const plan = run(
    'memory.set("a", {"list": [1.5, True, "🌽"]})\nprint(1)\nmemory.set("a", 2)',
    start,
    { language: 'python' },
  )
  const clips = timeline(start, plan)
  assert.equal(start.memory, undefined)
  const stopped = clips[1].step.state
  assert.deepEqual(stopped.memory, { a: { list: [1.5, true, '🌽'] } })
  assert.equal(clips[2].step.state.memory.a, 2)
  const next = run(
    'const x = memory.get("a"); x.list.push(false); memory.set("__proto__", x.list)',
    stopped,
  ).at(-1).state
  assert.deepEqual(next.memory.a, stopped.memory.a)
  assert.equal(
    run('print(memory.get("__proto__")[3])', next, { language: 'python' })[0].value,
    'False',
  )
})

test('scheduled helpers coordinate in field order and failed writes roll back', () => {
  const farm = purchase(unlocked(), 0, 'field')
  const programs = [
    {
      name: 'Count',
      helper: true,
      fields: [],
      code: 'def count():\n    memory.set("n", memory.get("n", 0) + 1)',
    },
    { name: 'First', fields: [0], code: 'use("Count")\ncount()' },
    {
      name: 'Second',
      fields: [1],
      language: 'typescript',
      code: 'memory.set("n",memory.get("n")+2)',
    },
  ]
  const source = 'farm.wait(); print(memory.get("n"))'
  assert.equal(run(source, farm, { programs }).at(-1).value, '3')
  programs[2].code += '; throw Error("failed")'
  const steps = run(source, farm, { programs })
  assert.equal(steps.at(-1).value, '1')
  assert.match(steps.find((s) => s.error).message, /failed/)
  assert.equal(timeline(farm, steps).at(-1).step.state.memory.n, 1)
})

for (const language of ['python', 'typescript']) {
  test(
    language + ' resolves helpers once, maps errors and rejects incompatible dependencies',
    () => {
      const helper = {
        language,
        name: 'Tools',
        fields: [],
        helper: true,
        code:
          language === 'python'
            ? 'print(1)\ndef check():\n    missing()'
            : 'print(1)\nfunction check() {\n missing()\n}',
      }
      const execute = (code, programs = [helper]) => run(code, initial(), { language, programs })
      const use = 'use("Tools")\n'
      assert.throws(() => execute(use + 'check()'), /Tools · Line 3/)
      assert.equal(execute(use + use + 'print(2)').length, 2)
      assert.equal(execute(use + 'print(2)').at(-1).line, 2)
      assert.throws(() => execute(use + 'missing()'), /^Error: Line 2/)
      assert.throws(() => execute(use, [{ ...helper, helper: false }]), /missing or disabled/)
      assert.throws(() => execute(use, [{ ...helper, name: 'Renamed' }]), /rename/)
      assert.throws(
        () =>
          execute(use, [{ ...helper, language: language === 'python' ? 'typescript' : 'python' }]),
        /same language/,
      )
      assert.throws(() => execute(use, [{ ...helper, code: use }]), /Circular/)
      assert.throws(() => execute('memory.set("x","' + 'é'.repeat(4200) + '")'), /8 KiB/)
      assert.throws(() => execute('memory.set("x", [print])'), /plain data/)
      for (const [doc, label] of [
        ['memory.', 'set'],
        ['memory.', 'get'],
        ['us', 'use'],
      ]) {
        const context = new CompletionContext(EditorState.create({ doc }), doc.length, true)
        assert.ok(farmCompletions(language)(context).options.some((o) => o.label === label))
      }
    },
  )
}

test('Python classes support constructors while imports and private access stay disabled', () => {
  const code =
    'class Plan:\n    def __init__(self, day):\n        self.day = day\nprint(Plan(5).day)'
  assert.equal(run(code, initial(), { language: 'python' })[0].value, '5')
  for (const statement of ['import os', 'open("file")', 'self.__class__', 'self.__init__()'])
    assert.throws(
      () => prepare('class Plan:\n    def read(self):\n        ' + statement),
      /system access/,
    )
})

test('Python rejects non-finite memory values before JSON encoding', () => {
  for (const value of ['nan', 'inf', '-inf'])
    assert.throws(
      () => run(`memory.set("x", [float("${value}")])`, initial(), { language: 'python' }),
      /Line 1 · ValueError: Memory needs finite numbers/,
    )
})

for (const language of ['python', 'typescript']) {
  test(language + ' workspace uses saved helper and routine versions across two tractors', () => {
    const farm = run('farm.buy(Gear.Workspace)', purchase(unlocked(), 0, 'field'), { language }).at(-1).state
    assert.equal(farm.workspace, true)
    const programs = [
      { language, name: 'Tools', helper: true, fields: [], code: 'print(field.name)', draft: 'missing()' },
      { language, name: 'North', fields: [0], code: 'use("Tools")', draft: 'print(42)' },
      { language, name: 'East', fields: [1], code: 'use("Tools")', draft: '' },
    ]
    const play = (code) => run(code, farm, { programs, language }).filter((s) => s.kind === 'print')
    assert.equal(play(programs[1].draft)[0].value, '42')
    const morning = () => play('farm.wait(1)').map((s) => [s.program, s.value])
    assert.deepEqual(morning(), [['North', 'North Field'], ['East', 'East Field']])
    programs[0] = saveFile(programs[0], 'print(123)', language)
    programs[1] = saveFile(programs[1], programs[1].draft, language)
    assert.deepEqual(morning(), [['North', '42'], ['East', '123']])
  })
}
