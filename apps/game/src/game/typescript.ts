import { constantNames } from './debug.ts'
import variant from '@jitl/quickjs-singlefile-browser-release-sync'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'
import { transform } from 'sucrase'
import type { Care } from './growing.ts'
import type { Bridge, Runner } from './planner.ts'
import { constantValue, gearAliases, member, pythonValues } from './pythonValues.ts'

const constants = Object.fromEntries(
  Object.entries(pythonValues).map(([name, ids]) => [
    name,
    {
      ...Object.fromEntries(ids.map((id) => [member(id), constantValue(name, id)])),
      ...(name === 'Gear' && gearAliases),
    },
  ]),
)

// Runs inside QuickJS. Keep the host callbacks private and only pass primitive
// values across the boundary. Getters always read the latest planned state.
const library = String.raw`
((read, emit, canWork) => {
  delete globalThis._read
  delete globalThis._emit
  delete globalThis._canWork
  for (const [name, values] of Object.entries(${JSON.stringify(constants)})) {
    Object.defineProperty(globalThis, name, { value: Object.freeze(values) })
  }
  function get(name, key = 0, daysAhead = 0) {
    const value = read(name, String(key), daysAhead)
    if (value === null) throw Error(read("error", "0"))
    return value
  }
  function send(kind, value = "", crop = "wheat", pair = false, care = "") {
    const line = Number(new Error().stack.match(/farm\.ts:(\d+)/)?.[1] || 0)
    const error = emit(kind, String(value), line, String(crop), Number(!!pair), care)
    if (error) throw Error(error)
  }
  function row(index) {
    return {
      index,
      get care() { return get("care",index) || null },
      get workMinutes() { return get("work_minutes", index) },
      get completed() { return get("completed", index) },
      get state() { return get("state", index) },
      get seed() { return get("seed", index) || null },
      get crop() { return get("crop", index) || null },
      get fertility() { return get("fertility", index) },
      get soil() { return get("soil", index) },
      get previous() { return get("previous", index) || null },
      get weeds() { return get("weeds", index) },
      get crates() { return get("crates", index) },
      get perennial() { return get("perennial", index) },
      get pickBy() { return get("pick_by", index) || null },
      get readyDay() { return get("ready_day", index) },
      get isReady() { return this.state === "ripe" },
      get isEmpty() { return this.state === "soil" || this.state === "tilled" },
      get needsWater() { return get("dry", index) },
      get frostSafe() { return get("frost_safe", index) },
      get moisture() {
        if (!get("sensor")) throw Error("Buy a moisture sensor for this field to read row.moisture.")
        return get("moisture", index)
      }
    }
  }
  // Keep the numeric column for arithmetic and existing memory values.
  class Position extends Number {
    toString() {
      return this.row === null ? "Garage" : "R" + (this.row + 1) + " C" + this.column
    }
  }
  function checkKey(key) {
    if (typeof key !== "string") throw Error("Use a string memory key.")
  }
  function plain(value, depth = 1) {
    if (depth > 16) throw Error("Memory accepts at most 16 levels.")
    if (typeof value === "string" || typeof value === "boolean" || Number.isFinite(value)) return
    if (value && typeof value === "object" && typeof value.toJSON !== "function") {
      if (value instanceof Position && Number.isFinite(value.valueOf())) return
      if (Array.isArray(value)) {
        for (const item of value) plain(item, depth + 1)
        return
      }
      const proto = Object.getPrototypeOf(value)
      if (proto === Object.prototype || proto === null) {
        for (const item of Object.values(value)) plain(item, depth + 1)
        return
      }
    }
    throw Error("Memory needs plain data.")
  }
  const memory = {
    get(key, fallback = null) {
      checkKey(key)
      const raw = get("memory", key)
      return raw ? JSON.parse(raw) : fallback
    },
    set(key, value) {
      checkKey(key)
      plain(value)
      send("memory", JSON.stringify([key, value]))
    }
  }
  const weather = {
    get season() { return get("season") },
    get seasonDay() { return get("season_day") },
    get year() { return get("year") },
    get rainExpected() { return get("rain") },
    get rainMoisture() { return get("rain_moisture") },
    forecast(daysAhead = 0) { return get("forecast", 0, typeof daysAhead === "number" ? daysAhead : -1) }
  }
  const field = {
    get size() { return Object.freeze(JSON.parse(get("field_size"))) },
    get sections() { return get("sections") },
    get site() { return get("site") },
    get remote() { return get("remote") },
    get index() { return get("index") },
    get name() { return get("name") },
    get rows() { return Array.from({length: get("count")}, (_, i) => row(i)) },
    get wide() { return get("wide") },
    get drill() { return get("drill") },
    get sensor() { return get("sensor") },
    get irrigation() { return get("irrigation") },
    get cratesPerRow() { return get("crates_per_row") },
    get greenhouse() { return get("greenhouse") },
    hasRipe(crop) { return field.rows.some(r => r.isReady && (crop == null || r.crop === crop)) },
    get needsWater() { return this.rows.some(r => r.needsWater) },
    get hasSoil() { return this.rows.some(r => r.state === "soil") },
    get hasTilled() { return this.rows.some(r => r.state === "tilled") }
  }
  const fieldChoice = "Choose an owned field from fields.all."
  // Hidden from enumeration so copying or serializing a handle works without the Farm computer.
  function hide(target, name, read) {
    Object.defineProperty(target, name, { get: read })
  }
  function fieldPlan(index) {
    const handle = {
      index,
      get name() { return get("field_name", index) },
      get scheduled() { return get("field_scheduled", index) },
      get priority() { return get("field_priority", index) },
      set priority(value) {
        if (!Number.isInteger(value) || value < 1 || value > 99)
          throw Error("Choose a whole number from 1 to 99 for priority.")
        send("priority", JSON.stringify([index, value]))
      },
      runPlan() {
        send("run_field", index)
        return get("job_result")
      },
      hasRipe(crop) { return get("field_has_ripe", JSON.stringify([index, crop == null ? null : String(crop)])) }
    }
    hide(handle, "needsWater", () => get("field_needs_water", index))
    hide(handle, "hasSoil", () => get("field_has_soil", index))
    hide(handle, "hasTilled", () => get("field_has_tilled", index))
    return handle
  }
  const fields = new Proxy({
    get(index) {
      if (!Number.isInteger(index) || index < 0 || index >= get("field_count")) throw Error(fieldChoice)
      return fieldPlan(index)
    },
    get all() { return Array.from({length: get("field_count")}, (_, i) => fieldPlan(i)) }
  }, {
    get(target, name) {
      if (typeof name !== "string" || name in target) return target[name]
      const handle = target.all.find(item => item.name.split(/\s+/)[0].toLowerCase() === name)
      if (!handle) throw Error(fieldChoice)
      return handle
    }
  })
  function machinePlan(unit) {
    const handle = {
      ...unit,
      run(script, crop, at) {
        if (typeof script !== "string" || !script.trim()) throw Error("Choose a saved machine script by name or ID.")
        const request = [unit.kind, unit.id, script]
        if (at != null) {
          if (typeof at !== "string") throw Error("Choose a start time like 09:30.")
          crop ??= Crop.Wheat
        }
        if (crop != null) {
          if (typeof crop !== "string") throw Error("Choose Crop.Wheat or another crop from the Crops panel.")
          request.push(crop)
        }
        if (at != null) request.push(at)
        send("run_machine", JSON.stringify(request))
        return get("job_result")
      }
    }
    hide(handle, "fuel", () => get("unit_fuel", unit.id))
    hide(handle, "minutesLeft", () => get("unit_minutes_left", unit.id))
    return handle
  }
  function selectMachine(kind, name) {
    if (typeof name !== "string") throw Error("Choose a machine by name or ID.")
    return machinePlan(JSON.parse(get(kind + "_info", name)))
  }
  const machines = {
    get all() { return JSON.parse(get("machines")).map(machinePlan) },
    get tractors() { return this.all.filter(unit => unit.kind === "tractor") },
    get harvesters() { return this.all.filter(unit => unit.kind === "harvester") },
    tractor(name = "") { return selectMachine("tractor", name) },
    harvester(name) { return selectMachine("harvester", name) }
  }
  const job = { get crop() { return get("job_crop") } }
  const machine = {
    get id() { return get("machine_id") },
    get name() { return get("machine_name") },
    get kind() { return get("machine_kind") },
    get fuel() { return get("machine_fuel") },
    get minutesLeft() { return get("machine_minutes_left") },
    get metres() { return get("machine_metres") },
    get tank() { return get("machine_tank") }
  }
  function harvesterValue(what) {
    if (get("machine_kind") !== "harvester") throw Error("Read harvester details in a harvester script.")
    return get(what)
  }
  function spot(number) {
    const read = () => JSON.parse(get("parking"))[number - 1]
    return Object.freeze({
      number,
      get tool() { return read()[1] },
      get machine() { return read()[2] },
      get isFree() { const [, tool, machine] = read(); return tool === null && machine === null },
      toString() { return "Spot " + number }
    })
  }
  const isSpot = (value) => typeof value === "object" && value !== null && Number.isInteger(value.number) && value.index === undefined
  function spotNumber(value) {
    const number = isSpot(value) ? value.number : value
    if (!Number.isInteger(number) || number < 1) throw Error("Choose a parking spot, such as parking.get(1).")
    return number
  }
  function go(value) {
    const number = spotNumber(value)
    if (get("tractor_spot") !== number) send("park", number)
  }
  const parking = {
    get all() { return JSON.parse(get("parking")).map(([number]) => spot(number)) },
    get(number) {
      const count = JSON.parse(get("parking")).length
      if (!Number.isInteger(number) || number < 1 || number > count) throw Error("Choose a parking spot from 1 to " + count + ".")
      return spot(number)
    },
  }
  function position(what) {
    const data = JSON.parse(get(what))
    return Object.freeze(Object.assign(new Position(data.column ?? 0), data))
  }
  const harvester = {
    get spot() { const number = harvesterValue("harvester_spot"); return number ? spot(number) : null },
    get position() { return position("harvester_position") },
    get row() { return row(get("harvester_row")) },
    get route() { return get("harvester_route").split(",") },
    get routeMinutes() { return get("harvester_route_minutes") },
    get model() { return get("harvester_model") },
    get fuelPerPass() { return get("harvester_fuel_per_pass") },
    get passMinutes() { return get("harvester_pass_minutes") },
    get travelMinutes() { return get("harvester_travel_minutes") },
    get isParked() { return get("harvester_in_garage") },
    get inGarage() { return get("harvester_in_garage") },
    get inField() { return !get("harvester_in_garage") },
    driveToField() { if (get("harvester_in_garage")) send("drive_harvester") },
    park(target) {
      if (target != null) send("park_harvester", spotNumber(target))
      else if (!get("harvester_in_garage")) send("park_harvester")
    },
    move(target) {
      if (isSpot(target)) send("park_harvester", target.number)
      else if (typeof target === "object" && target !== null) {
        const index = indexOf(target)
        if (get("harvester_in_garage") || index !== get("harvester_row")) send("move_harvester", index)
      } else if (Object.values(Direction).includes(target)) {
        send("move_harvester", target)
      } else {
        throw Error("Choose Direction.Right, Direction.Left, Direction.Up, Direction.Down or a row.")
      }
    },
    work(target) { send("work_harvester", target === undefined ? "current" : indexOf(target)) },
    canWork(target) {
      return get("harvester_can_work", target === undefined ? get("harvester_row") : indexOf(target))
    },
    get crops() { return JSON.parse(harvesterValue("machine_crops")) },
    get fuel() { return harvesterValue("machine_fuel") },
    get minutesLeft() { return harvesterValue("machine_minutes_left") },
    get metres() { return harvesterValue("machine_metres") },
    canHarvest(row) { return get("can_harvest", indexOf(row)) },
    harvest(rows) {
      send("harvest_rows", JSON.stringify((Array.isArray(rows) ? rows : [rows]).map(indexOf)))
      return get("job_result")
    }
  }
  function indexOf(row) {
    if (!Number.isInteger(row?.index)) throw Error("Choose a row in field.rows.")
    return row.index
  }
  function use(tool, row, crop, care) {
    if (tractor.tool !== tool) {
      const name = "Attachment." + tool[0].toUpperCase() + tool.slice(1)
      get("wrong_tool", tool)
      throw Error("Call tractor.park(), tractor.attach(" + name + ") and tractor.driveToField() before working.")
    }
    send("work", indexOf(row), crop, false, care)
  }
  const tractor = {
    get position() { return position("position") },
    get routeMinutes() { return get("route_minutes") },
    get route() { return get("route").split(",") },
    get row() { return row(get("tractor_row")) },
    move(target) {
      if (isSpot(target)) go(target)
      else if (typeof target === "object" && target !== null) {
        const index = indexOf(target)
        if (tractor.inGarage || index !== tractor.row.index) send("move", index)
      } else if (Object.values(Direction).includes(target)) {
        send("move", target)
      } else {
        throw Error("Choose Direction.Right, Direction.Left, Direction.Up, Direction.Down or a row.")
      }
    },
    get tool() { return get("tool") || null },
    get spot() { const number = get("tractor_spot"); return number ? spot(number) : null },
    get isParked() { return get("in_garage") },
    get model() { return get("model") },
    get fuel() { return get("fuel") },
    get fuelPerPass() { return get("fuel_per_pass") },
    get attachMinutes() { return get("attach_minutes") },
    get passMinutes() { return get("pass_minutes") },
    get inGarage() { return get("in_garage") },
    get inField() { return !get("in_garage") },
    get travelMinutes() { return get("travel_minutes") },
    get changeMinutes() { return get("change_minutes") },
    shuttle(crop, count) { send("shuttle", count, crop) },
    driveToField() { if (tractor.inGarage) send("drive") },
    park(target) {
      if (target != null) go(target)
      else if (tractor.inField) send("park")
    },
    attach(tool) { send("attach", tool ?? "") },
    detach(tool) { send("detach", tool ?? "") },
    work(row, crop) { send("work", row === undefined ? "current" : indexOf(row), crop) },
    workPair(row = tractor.row, crop) { send("work", indexOf(row), crop, true) },
    canWork(row = tractor.row, crop = "wheat", pair = false) {
      return canWork(indexOf(row), String(crop), Number(!!pair))
    },
    cultivate(row) { use("cultivator", row) },
    plant(row, crop) {
      if (row.state === "soil" && !field.drill) throw Error("Cultivate the row first, then park, attach the seeder and drive back.")
      use("seeder", row, crop)
    },
    harvest(row) {
      if (get("role"))
        throw Error("A tractor cannot harvest. Run a compatible harvester script from a field plan.")
      use("harvester", row)
    },
    fertilize(row) { use("sprayer", row, undefined, "fertilize") },
    weed(row) { use("sprayer", row, undefined, "weed") },
    clear(row) { use("cultivator", row, undefined, "clear") },
    water(row) { use("sprayer", row) }
  }
  const farm = {
    get events() {
      return JSON.parse(get("events")).map(([kind, day, daysLeft, crop, crates, reward, sowBy]) =>
        ({ kind, day, daysLeft, crop, crates, reward, sowBy }))
    },
    eventTonight(kind) { return get("event_tonight", kind) },
    get canDeliverRush() { return get("can_deliver_rush") },
    deliverRush() { send("rush") },
    get upkeep() { return get("upkeep") },
    discount(item) { return get("discount", item) },
    get netToday() { return get("net_today") },
    get farmCount() { return get("farm_count") },
    get localLeft() { return get("local_left") },
    get haulLeft() { return get("haul_left") },
    get autoHaul() { return get("auto_haul") },
    demand(item) { return get("demand", item) },
    margin(crop) { return get("margin", crop) },
    localStock(crop) { return get("local_stock", crop) },
    haulLimit(crop) { return get("haul_limit", crop) },
    sowingNeed(crop) { return get("sowing_need", crop) },
    readyFor(buyer) { return get("ready_for", buyer) },
    setRoute(auto) {
      if (typeof auto !== "boolean") throw Error("Use true or false to change a route.")
      send("route", Number(auto))
    },
    haul(crop, count) { send("haul", count, crop) },
    collect() { send("collect") },
    get balance() { return get("balance") },
    get day() { return get("day") },
    get season() { return get("season_number") },
    get rules() { const r = get("rules"); return r ? r.split(",") : [] },
    get codeLimit() { return get("code_limit") || null },
    hasRule(rule) { return get("has_rule", rule) },
    waterUse(crop) { return get("water_use", crop) },
    get minutesLeft() { return get("minutes_left") },
    get storageLeft() { return get("storage_left") },
    get storagePercent() { return get("storage_percent") },
    get buyer() { return get("buyer") || null },
    supplied(buyer) { return get("supplied", buyer) },
    get hasComputer() { return get("has_computer") },
    get orders() {
      return JSON.parse(get("orders")).map(([buyer, needs, reward, due, available, recurring]) =>
        ({ buyer, needs, reward, due, available, recurring }))
    },
    canAccept(buyer) { return get("can_accept", buyer) },
    accept(buyer) { send("accept", buyer) },
    cancel() { send("cancel") },
    get canDeliver() { return get("can_deliver") },
    get due() { return get("due") || null },
    inSeason(crop) { return get("in_season", crop) },
    affordableRows(crop) { return get("affordable_rows", crop) },
    harvest(crop) { send("dispatch", crop) },
    canPlant(crop) { return get("can_plant", crop) },
    expiringTonight(item) { return get("expiring_tonight", item) },
    expires(crop) { return get("expires", crop) || null },
    stock(crop) { return get("stock", crop) },
    surplus(crop) { return get("surplus", crop) },
    price(crop, daysAhead = 0) { return get("price", crop, typeof daysAhead === "number" ? daysAhead : -1) },
    need(crop) { return get("need", crop) },
    shortage(crop) { return get("shortage", crop) },
    sowBy(crop) {
      const day = get("sow_by", crop)
      return day === "" ? null : day
    },
    unlocked(crop) { return get("unlocked", crop) },
    get truckLeft() { return get("truck_left") },
    target(item) { return get("target", item) },
    hasPlant(product) { return get("has_plant", product) },
    canBuild(product) { return get("can_build", product) },
    build(product) { send("build", product) },
    shipLimit(crop) { return get("ship_limit", crop) },
    ship(crop, batches) { send("ship", batches, crop) },
    inTransit(product) { return get("in_transit", product) },
    inputs(product) { return get("inputs", product) },
    processing(product) { return get("processing", product) },
    space(product) { return get("space", product) },
    processLimit(product) { return get("process_limit", product) },
    process(product, batches) { send("process", batches, product) },
    sell(crop, count) { send("sell", count, crop) },
    deliver() { send("deliver") },
    buy(item) { send("buy", item) },
    hasHarvester(crop) { return get("has_harvester", crop) },
    canBuyHarvester(crop) { return get("can_buy_harvester", crop) },
    buyHarvester(crop) { send("buy_harvester", crop) },
    expand() { farm.buy("expand") },
    upgrade() { farm.buy("turbo") },
    sleep(days = 1) {
      if (!Number.isInteger(days) || days < 1 || days > 30) throw Error("Wait between 1 and 30 days.")
      for (let i = 0; i < days; i++) send("wait", 1)
    }
  }
  farm.wait = farm.sleep
  function print(...words) { send("print", words.map(String).join(" ")) }
  Object.assign(globalThis, {
    memory, field, fields, tractor, farm, machines, job, machine, harvester, parking,
    weather, print, console: {log: print}
  })
})(_read, _emit, _canWork)
`

const inspector = `
((snapshot) => {
  delete globalThis._snapshot
  const labels = new Map(Object.entries(${JSON.stringify(constantNames)}))
  const describe = Object.getOwnPropertyDescriptor, stringify = JSON.stringify, Stack = Error
  function show(x, depth=0) {
    if(typeof x==="string") return labels.get(x) || stringify(x.slice(0,80))+(x.length>80?"…":"")
    if(typeof x==="bigint") return "<bigint>"
    if(typeof x==="function") return "<function>"
    if(!x || typeof x!=="object") return String(x)
    if(depth>=3) return "…"
    const list=Array.isArray(x), parts=[]
    if(describe(x,"state")?.get && describe(x,"needsWater")?.get && typeof describe(x,"index")?.value==="number")
      return "Row("+describe(x,"index").value+")"
    for(const key in x){
      const prop=describe(x,key)
      if(!prop) continue
      if(parts.length===5){parts.push("…");break}
      parts.push((list?"":key.slice(0,60)+": ")+(prop.get?"<getter>":show(prop.value,depth+1)))
    }
    return ((list?"[":"{")+parts.join(", ")+(list?"]":"}")).slice(0,240)
  }
  let recording=true
  Object.defineProperty(globalThis,"__acreTrace",{value(line,fn,reads){
    if(!recording || !Number.isInteger(line) || typeof fn!=="string") return
    const pairs=[]
    for(const key of Object.keys(reads)){
      try {pairs.push([key,show(reads[key]())])} catch {}
    }
    const depth = Math.max(0, (new Stack().stack.match(/farm\\.ts:\\d+/g) || []).length - 1)
    recording=snapshot(line,fn,stringify([depth,pairs]))
  }})
})(_snapshot)
`

export async function loadTypeScript(): Promise<Runner> {
  const wasm = await newQuickJSWASMModuleFromVariant(variant)
  return (source, bridge) => {
    // Sucrase preserves physical lines, including multiline type annotations.
    const { code } = transform(source, { transforms: ['typescript'], disableESTransforms: true })
    const vm = wasm.newContext()
    try {
      vm.runtime.setMemoryLimit(16 * 1024 * 1024)
      // Let QuickJS report recursion before the worker exhausts its WASM stack.
      vm.runtime.setMaxStackSize(128 * 1024)
      const read = vm.newFunction('_read', (name, key, daysAhead) => {
        const value = bridge.read(
          vm.getString(name),
          vm.getString(key),
          daysAhead ? vm.getNumber(daysAhead) : 0,
        )
        if (value === null) return vm.null
        if (typeof value === 'string') return vm.newString(value)
        if (typeof value === 'number') return vm.newNumber(value)
        return value ? vm.true : vm.false
      })
      const canWork = vm.newFunction('_canWork', (row, crop, pair) =>
        bridge.canWork(vm.getNumber(row), vm.getString(crop), !!vm.getNumber(pair))
          ? vm.true
          : vm.false,
      )
      const emit = vm.newFunction('_emit', (kind, value, line, crop, pair, care) =>
        vm.newString(
          bridge.emit(
            vm.getString(kind) as Parameters<Bridge['emit']>[0],
            vm.getString(value),
            vm.getNumber(line),
            vm.getString(crop),
            !!vm.getNumber(pair),
            vm.getString(care) as Care | '',
          ),
        ),
      )
      for (const [key, fn] of Object.entries({ _read: read, _canWork: canWork, _emit: emit })) {
        vm.setProp(vm.global, key, fn)
        fn.dispose()
      }
      vm.unwrapResult(vm.evalCode(library, 'api.js')).dispose()
      if (bridge.trace) {
        const snapshot = vm.newFunction('_snapshot', (line, fn, json) => {
          try {
            return bridge.trace!(vm.getNumber(line), vm.getString(fn), vm.getString(json))
              ? vm.true
              : vm.false
          } catch {
            return vm.false
          }
        })
        vm.setProp(vm.global, '_snapshot', snapshot)
        snapshot.dispose()
        vm.unwrapResult(vm.evalCode(inspector, 'inspect.js')).dispose()
      }
      // Return the optional entry point without exposing a host callback or
      // shifting any user line. Each invocation gets its own QuickJS context.
      let result = vm.evalCode(code + '\n;typeof run === "function" ? run : undefined', 'farm.ts', {
        type: 'global',
        strict: true,
      })
      if (
        !result.error &&
        vm.typeof(result.value) === 'function' &&
        bridge.read('role', 0) === 'machine'
      ) {
        const entry = result.value
        const crop = vm.newString(String(bridge.read('job_crop', 0)))
        try {
          result = vm.callFunction(entry, vm.undefined, crop)
        } finally {
          crop.dispose()
          entry.dispose()
        }
      }
      if (result.error) {
        const error = result.error.consume((handle) => vm.dump(handle))
        const line = String(error?.stack).match(/farm\.ts:(\d+)/)?.[1]
        const message = String(error?.message ?? error).slice(0, 200) || 'Script failed.'
        throw Error((line ? 'Line ' + line + ' · ' : '') + message)
      }
      result.value.dispose()
    } finally {
      vm.dispose()
    }
  }
}
