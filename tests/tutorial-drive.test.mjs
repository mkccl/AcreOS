import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import { initial } from '../src/game/farm.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { driveLesson } from '../src/game/tutorial/drive.ts'
import { levels } from '../src/game/tutorial/levels.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

for (const language of ['python', 'typescript']) {
  for (const level of Object.keys(levels)) {
    test(`${language} ${level} tutorial matches the runtime after every block`, () => {
      const start = initial()
      const frames = driveLesson(language, level)
      let script = ''
      for (const { code, field } of frames) {
        if (code) script += code + '\n'
        const steps = script ? compilePlan(runners, script, start, { language }) : []
        assert.deepEqual(field, (steps.at(-1)?.state ?? start).fields[0], script)
      }
      const end = frames.at(-1).field
      assert.equal(end.last, -1)
      assert.equal(end.rows[0].state, 'tilled')
      assert.deepEqual(end.rows.slice(1), start.fields[0].rows.slice(1))
    })
  }
}
