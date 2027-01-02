import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { quota } from '../src/game/practice/quota.ts'
import { helper } from '../src/game/practice/helper.ts'
import { filter } from '../src/game/practice/filter.ts'
import { priority } from '../src/game/practice/priority.ts'
import { limits } from '../src/game/practice/limits.ts'
import { perishables } from '../src/game/practice/perishables.ts'
import { deadline } from '../src/game/practice/deadline.ts'
import { care } from '../src/game/practice/care.ts'
import { fleet } from '../src/game/practice/fleet.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const languages = ['python', 'typescript']

const newLessons = [quota, helper, filter, priority, limits, perishables, deadline, care, fleet]

function assertResultShape(result) {
  assert.equal(typeof result.done, 'boolean')
  assert.equal(typeof result.progress, 'string')
  assert.equal(typeof result.feedback, 'string')
  assert.ok(result.progress.length > 0 && result.progress.length <= 28, result.progress)
  assert.ok(result.feedback.length > 0 && result.feedback.length <= 140, result.feedback)
}

function play(lesson, language, code, { allowWaitMiss = false } = {}) {
  // The registered lesson carries the practice rules the game runs with.
  const start = lessons.find((l) => l.id === lesson.id).start()
  const before = structuredClone(start)
  const programs = lesson.programs?.[language] ?? []
  const steps = compilePlan(runners, code, start, { language, fieldId: 0, programs })
  for (const step of steps) {
    assert.ok(!step.error || (allowWaitMiss && step.kind === 'wait'), step.message)
  }
  const clips = timeline(start, steps)
  const after = clips.at(-1)?.step.state ?? start
  if (steps.length > 0) assert.deepEqual(after, steps.at(-1).state)
  assert.deepEqual(start, before)
  const snapshot = structuredClone(after)
  const result = lesson.check(after, steps)
  assertResultShape(result)
  assert.deepEqual(after, snapshot)
  return { steps, clips, after, result }
}

test('all 9 new exercises satisfy copy limits, fresh starts and non-mutating checks', () => {
  for (const lesson of newLessons) {
    assert.ok(lesson.title.length > 0 && lesson.title.length <= 22, lesson.title)
    assert.ok(lesson.goal.length > 0 && lesson.goal.length <= 110, lesson.goal)
    const a = lesson.start()
    const b = lesson.start()
    assert.deepEqual(a, b)
    assert.notEqual(a, b)
    assert.notEqual(a.fields[0], b.fields[0])
    const initialCheck = lesson.check(a)
    assertResultShape(initialCheck)
    assert.equal(initialCheck.done, false)

    a.fields[0].rows[0].state = 'ripe'
    assert.deepEqual(b, lesson.start())

    for (const language of languages) {
      assert.ok(lesson.starter[language].trim().length > 0)
      const hints = lesson.hints[language]
      assert.equal(hints.length, 2)
      assert.ok(hints[0].length > 0 && hints[1].length > 0)
      assert.notEqual(hints[0], hints[1])
    }
  }
})

for (const language of languages) {
  // 1. quota (Variables & counting)
  test(`quota (${language}): starter fails cleanly, reference and alternates pass, shortcuts fail`, () => {
    const starter = play(quota, language, quota.starter[language])
    assert.equal(starter.result.done, false)
    assert.match(starter.result.progress, /4\/3/)

    const ref =
      language === 'python'
        ? quota.starter.python + '\n        planted += 1'
        : quota.starter.typescript.replace(
            'tractor.plant(row, Crop.Carrot);\n    }',
            'tractor.plant(row, Crop.Carrot);\n    }\n    planted++;',
          )
    assert.equal(play(quota, language, ref).result.done, true)

    // Alternate: plant the last 3 tilled rows (rows 2, 4, 5) instead of the first 3.
    const alt =
      language === 'python'
        ? `planted = 0
for row in reversed(field.rows):
    if row.state == RowState.Tilled:
        tractor.move(row)
        for d in tractor.route:
            tractor.move(d)
            tractor.plant(row, Crop.Carrot)
        planted += 1
        if planted == 3:
            break`
        : `let planted = 0;
for (const row of [...field.rows].reverse()) {
  if (row.state === RowState.Tilled) {
    tractor.move(row);
    for (const d of tractor.route) {
      tractor.move(d);
      tractor.plant(row, Crop.Carrot);
    }
    planted++;
    if (planted === 3) break;
  }
}`
    assert.equal(play(quota, language, alt).result.done, true)

    // Reject wrong crop (wheat), waiting overnight, and under-planting (2 rows).
    assert.equal(play(quota, language, ref.replaceAll('Crop.Carrot', 'Crop.Wheat')).result.done, false)
    assert.equal(play(quota, language, ref + '\nfarm.wait(1)').result.done, false)
    assert.equal(play(quota, language, ref.replace('target = 3', 'target = 2')).result.done, false)
  })

  // 2. helper (Functions & parameters)
  test(`helper (${language}): starter fails cleanly, reference and alternates pass, shortcuts fail`, () => {
    const starter = play(helper, language, helper.starter[language])
    assert.equal(starter.result.done, false)
    assert.match(starter.result.progress, /0\/6/)

    const ref =
      language === 'python'
        ? `def work_row(row, crop=Crop.Wheat):
    tractor.move(row)
    for direction in tractor.route:
        tractor.move(direction)
        tractor.work(row, crop)

tractor.drive_to_field()
for row in field.rows:
    if row.state == RowState.Soil:
        work_row(row)

tractor.park()
tractor.attach(Attachment.Seeder)
tractor.drive_to_field()
for row in field.rows:
    if row.state == RowState.Tilled:
        work_row(row, Crop.Carrot)`
        : `function workRow(row, crop = Crop.Wheat) {
  tractor.move(row);
  for (const direction of tractor.route) {
    tractor.move(direction);
    tractor.work(row, crop);
  }
}

tractor.driveToField();
for (const row of field.rows) {
  if (row.state === RowState.Soil) {
    workRow(row);
  }
}

tractor.park();
tractor.attach(Attachment.Seeder);
tractor.driveToField();
for (const row of field.rows) {
  if (row.state === RowState.Tilled) {
    workRow(row, Crop.Carrot);
  }
}`
    assert.equal(play(helper, language, ref).result.done, true)

    // Alternate: separate plant loop using tractor.plant without modifying work_row.
    const alt =
      language === 'python'
        ? helper.starter.python +
          `\nfor row in reversed(field.rows):
    tractor.move(row)
    for d in tractor.route:
        tractor.move(d)
        tractor.plant(row, Crop.Carrot)`
        : helper.starter.typescript +
          `\nfor (const row of [...field.rows].reverse()) {
  tractor.move(row);
  for (const d of tractor.route) {
    tractor.move(d);
    tractor.plant(row, Crop.Carrot);
  }
}`
    assert.equal(play(helper, language, alt).result.done, true)

    // Reject planting default wheat instead of carrots or advancing a day.
    const wheatMistake = ref.replace('Crop.Carrot', 'Crop.Wheat')
    assert.equal(play(helper, language, wheatMistake).result.done, false)
    assert.equal(play(helper, language, ref + '\nfarm.wait(1)').result.done, false)
  })

  // 3. filter (Lists & filtering)
  test(`filter (${language}): starter fails cleanly, reference and alternates pass, shortcuts fail`, () => {
    const starter = play(filter, language, filter.starter[language])
    assert.equal(starter.result.done, false)
    assert.match(starter.result.progress, /Non-loam/)

    const ref =
      language === 'python'
        ? filter.starter.python.replace(
            'row.state == RowState.Tilled',
            'row.state == RowState.Tilled and row.soil == "loam"',
          )
        : filter.starter.typescript.replace(
            'row.state === RowState.Tilled',
            'row.state === RowState.Tilled && row.soil === "loam"',
          )
    assert.equal(play(filter, language, ref).result.done, true)

    // Alternate: plain loop with if check instead of comprehension/filter.
    const alt =
      language === 'python'
        ? `for row in field.rows:
    if row.soil == "loam" and row.state == RowState.Tilled:
        tractor.move(row)
        for d in tractor.route:
            tractor.move(d)
            tractor.work(row, Crop.Soybean)`
        : `for (const row of field.rows) {
  if (row.soil === "loam" && row.state === RowState.Tilled) {
    tractor.move(row);
    for (const d of tractor.route) {
      tractor.move(d);
      tractor.work(row, Crop.Soybean);
    }
  }
}`
    assert.equal(play(filter, language, alt).result.done, true)

    // Reject wrong crop and waiting overnight.
    assert.equal(play(filter, language, ref.replace('Crop.Soybean', 'Crop.Wheat')).result.done, false)
    assert.equal(play(filter, language, ref + '\nfarm.wait(1)').result.done, false)
  })

  // 4. priority (Sorting / choosing the best option)
  test(`priority (${language}): starter fails cleanly, reference and alternates pass, shortcuts fail`, () => {
    const starter = play(priority, language, priority.starter[language])
    assert.equal(starter.result.done, false)
    assert.match(starter.result.progress, /7\/12/)

    const ref =
      language === 'python'
        ? priority.starter.python.replace(
            'for row in ripe:',
            'ripe.sort(key=lambda row: row.crates, reverse=True)\nfor row in ripe:',
          )
        : priority.starter.typescript.replace(
            'for (const row of ripe)',
            'ripe.sort((a, b) => b.crates - a.crates);\nfor (const row of ripe)',
          )
    assert.equal(play(priority, language, ref).result.done, true)

    // Alternate: manually pick rows yielding at least 3 crates in reverse order.
    const alt =
      language === 'python'
        ? `for row in reversed(field.rows):
    if row.is_ready and row.crates >= 3:
        tractor.move(row)
        if tractor.can_work(row):
            for d in tractor.route:
                tractor.move(d)
                tractor.harvest(row)`
        : `for (const row of [...field.rows].reverse()) {
  if (row.isReady && row.crates >= 3) {
    tractor.move(row);
    if (tractor.canWork(row)) {
      for (const d of tractor.route) {
        tractor.move(d);
        tractor.harvest(row);
      }
    }
  }
}`
    assert.equal(play(priority, language, alt).result.done, true)

    // Reject waiting overnight to harvest more rows and buying wide/turbo upgrades.
    const waitCode =
      language === 'python'
        ? priority.starter.python + '\nfarm.wait(1)\n' + priority.starter.python
        : `{\n${priority.starter.typescript}\n}\nfarm.wait(1);\n{\n${priority.starter.typescript}\n}`
    assert.equal(play(priority, language, waitCode).result.done, false)
    assert.equal(
      play(priority, language, 'farm.buy(Gear.Turbo)\n' + priority.starter[language]).result.done,
      false,
    )
  })

  // 5. limits (While loops & shift limits)
  test(`limits (${language}): starter fails cleanly, reference and alternates pass, shortcuts fail`, () => {
    const starter = play(limits, language, limits.starter[language])
    assert.equal(starter.result.done, false)
    assert.match(starter.result.progress, /1\/3/)

    const ref =
      language === 'python'
        ? limits.starter.python.replace(
            '120',
            'tractor.pass_minutes + tractor.travel_minutes',
          )
        : limits.starter.typescript.replace(
            '120',
            'tractor.passMinutes + tractor.travelMinutes',
          )
    assert.equal(play(limits, language, ref).result.done, true)

    // Alternate: for loop with break checking remaining shift minutes, then park.
    const alt =
      language === 'python'
        ? `for row in field.rows:
    if farm.minutes_left < tractor.pass_minutes + tractor.travel_minutes:
        break
    tractor.move(row)
    for d in tractor.route:
        tractor.move(d)
        tractor.work(row)
tractor.park()`
        : `for (const row of field.rows) {
  if (farm.minutesLeft < tractor.passMinutes + tractor.travelMinutes) break;
  tractor.move(row);
  for (const d of tractor.route) {
    tractor.move(d);
    tractor.work(row);
  }
}
tractor.park();`
    assert.equal(play(limits, language, alt).result.done, true)

    // Reject skipping park, buying turbo upgrade, and advancing day.
    const noPark =
      language === 'python'
        ? ref.replace('tractor.park()', '')
        : ref.replace('tractor.park();', '')
    assert.equal(play(limits, language, noPark).result.done, false)
    assert.equal(play(limits, language, 'farm.buy(Gear.Turbo)\n' + ref).result.done, false)
    assert.equal(play(limits, language, ref + '\nfarm.wait(1)').result.done, false)
  })

  // 6. perishables (Urgency / pick_by across 2 days)
  test(`perishables (${language}): starter spoils lettuce, reference and alternates pass, shortcuts fail`, () => {
    const starter = play(perishables, language, perishables.starter[language])
    assert.equal(starter.result.done, false)
    assert.match(starter.result.progress, /spoiled/)

    const ref =
      language === 'python'
        ? perishables.starter.python.replace(
            'for row in field.rows:\n        if row.is_ready:',
            'ripe = sorted([r for r in field.rows if r.is_ready], key=lambda r: r.pick_by)\n    for row in ripe:',
          )
        : perishables.starter.typescript.replace(
            'for (const row of field.rows) {\n    if (row.isReady) {',
            'const ripe = field.rows.filter((r) => r.isReady).sort((a, b) => a.pickBy - b.pickBy);\n  for (const row of ripe) {\n    if (true) {',
          )
    assert.equal(play(perishables, language, ref).result.done, true)

    // Alternate: explicitly pick expiring rows on day 6, wait, then pick the rest on day 7.
    const alt =
      language === 'python'
        ? `for row in field.rows:
    if row.is_ready and row.pick_by == farm.day:
        tractor.move(row)
        for d in tractor.route:
            tractor.move(d)
            tractor.harvest(row)
farm.wait(1)
for row in field.rows:
    if row.is_ready:
        tractor.move(row)
        for d in tractor.route:
            tractor.move(d)
            tractor.harvest(row)`
        : `for (const row of field.rows) {
  if (row.isReady && row.pickBy === farm.day) {
    tractor.move(row);
    for (const d of tractor.route) {
      tractor.move(d);
      tractor.harvest(row);
    }
  }
}
farm.wait(1);
for (const row of field.rows) {
  if (row.isReady) {
    tractor.move(row);
    for (const d of tractor.route) {
      tractor.move(d);
      tractor.harvest(row);
    }
  }
}`
    assert.equal(play(perishables, language, alt).result.done, true)

    // Reject stopping after day 6, waiting an extra day into spoilage, and buying turbo.
    const daySixOnly = alt.split('farm.wait(1)')[0]
    assert.equal(play(perishables, language, daySixOnly).result.done, false)
    assert.equal(play(perishables, language, ref + '\nfarm.wait(1)').result.done, false)
    assert.equal(
      play(perishables, language, 'farm.buy(Gear.Turbo)\n' + perishables.starter[language]).result.done,
      false,
    )
  })

  // 7. deadline (Multi-day contract planning)
  test(`deadline (${language}): starter falls short, reference and alternates pass, shortcuts fail`, () => {
    const starter = play(deadline, language, deadline.starter[language])
    assert.equal(starter.result.done, false)
    assert.match(starter.result.progress, /8\/10/)

    const ref =
      language === 'python'
        ? `${deadline.starter.python}

if farm.shortage(Crop.Carrot) > 0:
    need = farm.shortage(Crop.Carrot)
    switch_tool(Attachment.Cultivator)
    for row in field.rows[:need]:
        tractor.move(row)
        for d in tractor.route:
            tractor.move(d)
            tractor.cultivate(row)
    switch_tool(Attachment.Seeder)
    work_all(RowState.Tilled, Crop.Carrot)
    farm.wait(2)
    switch_tool(Attachment.Harvester)
    work_all(RowState.Ripe)
    farm.deliver()`
        : `${deadline.starter.typescript}

if (farm.shortage(Crop.Carrot) > 0) {
  const need = farm.shortage(Crop.Carrot);
  switchTool(Attachment.Cultivator);
  for (const row of field.rows.slice(0, need)) {
    tractor.move(row);
    for (const d of tractor.route) {
      tractor.move(d);
      tractor.cultivate(row);
    }
  }
  switchTool(Attachment.Seeder);
  workAll(RowState.Tilled, Crop.Carrot);
  farm.wait(2);
  switchTool(Attachment.Harvester);
  workAll(RowState.Ripe);
  farm.deliver();
}`
    assert.equal(play(deadline, language, ref).result.done, true)

    // Alternate: cultivate and replant all 6 rows on day 3, wait day-by-day in a while loop, then harvest & deliver.
    const alt =
      language === 'python'
        ? `${deadline.starter.python}
switch_tool(Attachment.Cultivator)
work_all(RowState.Soil)
switch_tool(Attachment.Seeder)
work_all(RowState.Tilled, Crop.Carrot)
while not any(r.is_ready for r in field.rows):
    farm.wait(1)
switch_tool(Attachment.Harvester)
work_all(RowState.Ripe)
farm.deliver()`
        : `${deadline.starter.typescript}
switchTool(Attachment.Cultivator);
workAll(RowState.Soil);
switchTool(Attachment.Seeder);
workAll(RowState.Tilled, Crop.Carrot);
while (!field.rows.some((r) => r.isReady)) {
  farm.wait(1);
}
switchTool(Attachment.Harvester);
workAll(RowState.Ripe);
farm.deliver();`
    assert.equal(play(deadline, language, alt).result.done, true)

    // Reject packing without delivering, missing the deadline, and delivering to a late/different buyer.
    const noDeliver = ref.replace(/farm\.deliver\(\);?(\s*\}?\s*)$/, '$1')
    const packed = play(deadline, language, noDeliver)
    assert.equal(packed.result.done, false)
    assert.match(packed.result.feedback, /deliver/i)

    const missed = play(deadline, language, noDeliver + '\nfarm.wait(1)', { allowWaitMiss: true })
    assert.equal(missed.result.done, false)
    assert.equal(missed.result.progress, 'Order missed')

    const lateGrocer = play(
      deadline,
      language,
      noDeliver + '\nfarm.wait(2)\nfarm.accept(Buyer.Grocer)\nfarm.deliver()',
      { allowWaitMiss: true },
    )
    assert.equal(lateGrocer.result.done, false)
  })

  // 8. care (Weather & field care)
  test(`care (${language}): starter wastes time watering, reference and alternates pass, shortcuts fail`, () => {
    const starter = play(care, language, care.starter[language])
    assert.equal(starter.result.done, false)
    assert.match(starter.result.progress, /0\/4/)
    assert.match(starter.result.feedback, /rain/i)

    const ref =
      language === 'python'
        ? care.starter.python.replace(
            'if row.needs_water:',
            'if row.needs_water and not weather.rain_expected:',
          )
        : care.starter.typescript.replace(
            'if (row.needsWater)',
            'if (row.needsWater && !weather.rainExpected)',
          )
    assert.equal(play(care, language, ref).result.done, true)

    // Alternate: single pass over field.rows handling weeds and low fertility.
    const alt =
      language === 'python'
        ? `for row in field.rows:
    if row.weeds:
        tractor.move(row)
        for d in tractor.route:
            tractor.move(d)
            tractor.weed(row)
    elif row.fertility < 35:
        tractor.move(row)
        for d in tractor.route:
            tractor.move(d)
            tractor.fertilize(row)`
        : `for (const row of field.rows) {
  if (row.weeds) {
    tractor.move(row);
    for (const d of tractor.route) {
      tractor.move(d);
      tractor.weed(row);
    }
  } else if (row.fertility < 35) {
    tractor.move(row);
    for (const d of tractor.route) {
      tractor.move(d);
      tractor.fertilize(row);
    }
  }
}`
    assert.equal(play(care, language, alt).result.done, true)

    // Reject waiting overnight and buying turbo/irrigation shortcuts.
    assert.equal(play(care, language, ref + '\nfarm.wait(1)').result.done, false)
    assert.equal(
      play(care, language, 'farm.buy(Gear.Turbo)\n' + care.starter[language]).result.done,
      false,
    )
    assert.equal(
      play(care, language, 'farm.buy(Gear.Irrigation)\n' + care.starter[language]).result.done,
      false,
    )
  })

  // 9. fleet (Two fields / multi-tractor coordination)
  test(`fleet (${language}): starter duplicates East wheat, reference and alternates pass, shortcuts fail`, () => {
    const starter = play(fleet, language, fleet.starter[language])
    assert.equal(starter.result.done, false)
    assert.match(starter.result.progress, /6\/10/)
    assert.match(starter.result.feedback, /East Field/)

    const ref =
      language === 'python'
        ? fleet.starter.python.replace('needed = farm.need(crop)', 'needed = farm.shortage(crop)')
        : fleet.starter.typescript.replace(
            'let needed = farm.need(crop);',
            'let needed = farm.shortage(crop);',
          )
    assert.equal(play(fleet, language, ref).result.done, true)

    // Alternate: plant 4 carrots directly on North Field, wait day-by-day, harvest and deliver.
    const alt =
      language === 'python'
        ? `for row in field.rows[:4]:
    tractor.move(row)
    for d in tractor.route:
        tractor.move(d)
        tractor.plant(row, Crop.Carrot)
farm.wait(1)
farm.wait(1)
tractor.park()
tractor.attach(Attachment.Harvester)
tractor.drive_to_field()
for row in field.rows:
    if row.is_ready:
        tractor.move(row)
        for d in tractor.route:
            tractor.move(d)
            tractor.harvest(row)
farm.deliver()`
        : `for (const row of field.rows.slice(0, 4)) {
  tractor.move(row);
  for (const d of tractor.route) {
    tractor.move(d);
    tractor.plant(row, Crop.Carrot);
  }
}
farm.wait(1);
farm.wait(1);
tractor.park();
tractor.attach(Attachment.Harvester);
tractor.driveToField();
for (const row of field.rows) {
  if (row.isReady) {
    tractor.move(row);
    for (const d of tractor.route) {
      tractor.move(d);
      tractor.harvest(row);
    }
  }
}
farm.deliver();`
    assert.equal(play(fleet, language, alt).result.done, true)

    // Reject expanding North Field, missing the deadline, and packing without delivering.
    assert.equal(play(fleet, language, 'farm.expand()\n' + ref).result.done, false)
    const noDeliver = alt.replace(/farm\.deliver\(\);?\s*$/, '')
    assert.equal(play(fleet, language, noDeliver).result.done, false)
    const missed = play(fleet, language, noDeliver + '\nfarm.wait(1)', { allowWaitMiss: true })
    assert.equal(missed.result.done, false)
    assert.equal(missed.result.progress, 'Order missed')
  })
}
