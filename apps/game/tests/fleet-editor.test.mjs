import test from 'node:test'
import assert from 'node:assert/strict'
import { apiReferenceFor, apiTopics, entriesForTopic } from '../src/game/apiSearch.ts'
import { initial, newField } from '../src/game/farm.ts'
import { machines, renameMachine } from '../src/game/machines.ts'
import { suggestions } from '../src/game/workspaceLanguage.ts'
import { bundle } from '../src/game/prepare.ts'

const farm = initial()
farm.fields.push(newField(1))
const fleet = {
  machines: machines(renameMachine(farm, 'harvester-grain', 'Gold')),
  programs: [
    { name: 'Sow "spring"', role: 'machine', machines: ['tractor-1'] },
    { name: 'Sow east', role: 'machine', machines: ['tractor-2'] },
    { name: 'Harvest', role: 'machine', machines: ['harvester-grain'] },
    { name: 'Paused', role: 'machine', machines: [] },
  ],
  field: farm.fields[0],
  fields: farm.fields,
}

for (const language of ['python', 'typescript']) {
  const options = (role, prefix, suffix = '') =>
    suggestions(prefix + suffix, prefix.length, language, [], { ...fleet, role })
  const labels = async (...args) => (await options(...args)).map((item) => item.label)
  const py = language === 'python'
  const vehicleMembers = [
    'id',
    'name',
    'kind',
    'model',
    'field',
    'fuel',
    py ? 'minutes_left' : 'minutesLeft',
    'scripts',
    py ? 'script_ids' : 'scriptIds',
    'run',
  ]

  test(language + ' API topics and editor suggestions match the active job or plan', async () => {
    for (const role of ['field', 'farm', 'tractor', 'harvester']) {
      const entries = apiReferenceFor(language, role)
      const byTopic = Object.keys(apiTopics).flatMap((t) => entriesForTopic(entries, t))
      assert.deepEqual(new Set(byTopic), new Set(entries))
      assert.ok(entriesForTopic(entries, 'fleet').length > 0)
      const farmMembers = await labels(role, 'farm.')
      assert.ok(!farmMembers.includes('sleep'))
      assert.ok(!farmMembers.includes('wait') && !farmMembers.includes('harvest'))
      assert.equal((await labels(role, 'tractor.')).includes('plant'), role === 'tractor')
      assert.equal((await labels(role, 'harvester.')).includes('harvest'), role === 'harvester')
      assert.equal((await labels(role, 'fields.')).includes('north'), role === 'farm')
      assert.equal((await labels(role, 'machines.')).includes('tractor'), role === 'field')
    }
    assert.ok(!(await labels('tractor', 'tractor.')).includes('harvest'))
    assert.deepEqual(await labels('tractor', 'Attachment.'), ['Cultivator', 'Seeder', 'Sprayer'])
    assert.ok((await labels('harvester', 'machine.')).includes(py ? 'minutes_left' : 'minutesLeft'))
    assert.deepEqual(await labels('harvester', 'job.'), ['crop'])
    const loop = py ? 'for strip in field.rows:\n    ' : 'for (const strip of field.rows) {\n  '
    assert.deepEqual(await labels('harvester', loop + 'harvester.harvest('), ['strip'])
    assert.throws(() => bundle('farm . sleep()', true, language, []), /sleep/)
    assert.throws(() => bundle('farm.wait(1)', true, language, []), /wait/)
  })

  test(language + ' global scripts can drive directly and call linked jobs', async () => {
    assert.ok((await labels('global', 'farm.')).includes('sleep'))
    assert.ok((await labels('global', 'farm.')).includes('wait'))
    assert.ok((await labels('global', 'farm.')).includes('harvest'))
    assert.deepEqual(await labels('global', 'Attachment.'), ['Cultivator', 'Seeder', 'Sprayer'])
    assert.ok((await labels('global', 'tractor.')).includes('move'))
    assert.deepEqual(await labels('global', 'machines.tractor().'), vehicleMembers)
    assert.deepEqual(await labels('global', 'machines.tractor().run("'), ['Sow "spring"'])
  })

  test(
    language + ' completes owned machine collections, selectors and loop variables',
    async () => {
      for (const role of ['global', 'field']) {
        const inventory = await labels(role, 'machines.')
        for (const list of ['all', 'tractors', 'harvesters']) {
          assert.ok(inventory.includes(list))
          const loop = py
            ? 'for unit in machines.' + list + ':\n    '
            : 'for (const unit of machines.' + list + ') {\n  '
          assert.deepEqual(await labels(role, loop + 'unit.'), vehicleMembers)
          assert.deepEqual(await labels(role, 'machines.' + list + '[0].'), vehicleMembers)
        }
        assert.deepEqual(await labels(role, 'machines.harvester("grain").'), vehicleMembers)
      }
    },
  )

  test(language + ' field plan suggests only jobs linked to the requested machine', async () => {
    const alias = py ? 'driver = machines.tractor()\n' : 'const driver = machines.tractor();\n'
    assert.deepEqual(await labels('field', alias + 'driver.'), vehicleMembers)
    assert.deepEqual(await labels('field', 'machines.tractor("'), ['A84–01'])
    assert.deepEqual(await labels('field', 'machines.harvester("grain").run("'), ['Harvest'])
    assert.deepEqual(await labels('field', 'machines.harvester("Gold").run('), ['Harvest'])
    assert.deepEqual(await labels('field', 'machines.tractor("A84-01").run('), ['Sow "spring"'])
    assert.deepEqual(await labels('field', 'machines.tractor("tractor-2").run("'), [])
    const prefix = alias + 'driver.run("So'
    const suffix = '", Crop.Wheat)'
    const [option] = await options('field', prefix, suffix)
    const result = prefix.slice(0, option.from) + option.text + (prefix + suffix).slice(option.to)
    assert.equal(result, alias + 'driver.run(' + JSON.stringify('Sow "spring"') + ', Crop.Wheat)')
    const comment = py ? '# ' : '// '
    assert.deepEqual(await labels('field', comment + 'machines.tractor('), [])
    assert.deepEqual(await labels('field', alias + comment + 'driver.run("'), [])
  })

  test(language + ' farm plan completes field names and field handles in scope', async () => {
    const names = await labels('farm', 'fields.')
    assert.ok(names.includes('east') && !names.includes('south'))
    const loop = py ? 'for plot in fields.all:\n    ' : 'for (const plot of fields.all) {\n  '
    for (const prefix of ['fields.east.', 'fields.get(0).', 'fields.all[1].', loop + 'plot.']) {
      const props = await labels('farm', prefix)
      assert.ok(props.includes(py ? 'run_plan' : 'runPlan'))
      assert.ok(props.includes('priority'))
    }
    assert.deepEqual(await labels('farm', 'plot.'), [])
  })
}

test('job completion shows the readable name but inserts the stable ID', async () => {
  const programs = [{ ...fleet.programs[0], scriptId: '#K7NP2X' }]
  for (const language of ['python', 'typescript']) {
    for (const query of ['So', '#K7']) {
      const prefix = 'machines.tractor().run("' + query
      const [item] = await suggestions(prefix + '")', prefix.length, language, [], {
        ...fleet,
        programs,
        role: 'global',
      })
      assert.equal(item.label, programs[0].name)
      assert.equal(item.detail, programs[0].scriptId)
      assert.equal(item.text, '#K7NP2X"')
    }
  }
})
