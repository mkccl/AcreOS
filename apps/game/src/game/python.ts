import { constantNames } from './debug.ts'
import { compilePlan, type Bridge, type Runner, type RunOptions } from './planner.ts'
import type { Farm } from './farm.ts'
import { constantValue, gearAliases, member, pythonValues } from './pythonValues.ts'

export { prepare } from './prepare.ts'

// String-backed constants keep old saves and the bridge compatible. Give each
// script its own namespace instances, just like field, tractor and farm.
const namespaces = Object.entries(pythonValues)

const library = `
import json as _json
from math import isfinite as _isfinite
from _bridge import _emit, _read, _source, _can_work
class _Constants:
    def __setattr__(self, name, value):
        raise AttributeError("Game constants are read-only.")
${namespaces
  .map(([name, ids]) =>
    [
      `class ${name}(_Constants):`,
      ...ids.map((id) => `    ${member(id)} = ${JSON.stringify(constantValue(name, id))}`),
      ...(name === 'Gear'
        ? Object.entries(gearAliases).map(([alias, id]) => `    ${alias} = ${JSON.stringify(id)}`)
        : []),
    ].join('\n'),
  )
  .join('\n')}
_line = 0
def _get(what, key=0, days_ahead=0):
    value = _read(what, key, days_ahead)
    if value is None:
        raise ValueError(_read("error", 0))
    return value
def _mark(n):
    global _line
    _line = n
def _send(kind, value="", crop=Crop.Wheat, pair=False, care=""):
    error = _emit(kind, str(value), _line, str(crop), pair, care)
    if error:
        raise ValueError(error)
class _Row:
    care = property(lambda self: _get("care", self.index) or None)
    work_minutes = property(lambda self: _get("work_minutes", self.index))
    completed = property(lambda self: _get("completed", self.index))
    def __init__(self, i):
        self.index = i
    state = property(lambda self: _get("state", self.index))
    seed = property(lambda self: _get("seed", self.index) or None)
    crop = property(lambda self: _get("crop", self.index) or None)
    ready_day = property(lambda self: _get("ready_day", self.index))
    pick_by = property(lambda self: _get("pick_by", self.index) or None)
    is_ready = property(lambda self: self.state == RowState.Ripe)
    is_empty = property(lambda self: self.state in (RowState.Soil, RowState.Tilled))
    needs_water = property(lambda self: _get("dry", self.index))
    frost_safe = property(lambda self: _get("frost_safe", self.index))
    soil = property(lambda self: _get("soil", self.index))
    fertility = property(lambda self: _get("fertility", self.index))
    previous = property(lambda self: _get("previous", self.index) or None)
    weeds = property(lambda self: _get("weeds", self.index))
    crates = property(lambda self: _get("crates", self.index))
    perennial = property(lambda self: _get("perennial", self.index))
    @property
    def moisture(self):
        if not _get("sensor"):
            raise ValueError("Buy a moisture sensor for this field to read row.moisture.")
        return _get("moisture", self.index)
class _Event:
    def __init__(self, values):
        self.kind, self.day, self.days_left, self.crop, self.crates, self.reward, self.sow_by = values
class _Order:
    def __init__(self, values):
        self.buyer, self.needs, self.reward, self.due, self.available, self.recurring = values
class _Weather:
    season = property(lambda self: _get("season"))
    season_day = property(lambda self: _get("season_day"))
    year = property(lambda self: _get("year"))
    rain_expected = property(lambda self: _get("rain"))
    rain_moisture = property(lambda self: _get("rain_moisture"))
    def forecast(self, days_ahead=0):
        return _get("forecast", 0, days_ahead if type(days_ahead) in (int, float) else -1)
class _Size:
    def __init__(self):
        size = _json.loads(_get("field_size"))
        self.rows, self.columns, self.tiles = size["rows"], size["columns"], size["tiles"]
class _Field:
    size = property(lambda self: _Size())
    sections = property(lambda self: _get("sections"))
    site = property(lambda self: _get("site"))
    remote = property(lambda self: _get("remote"))
    name = property(lambda self: _get("name"))
    index = property(lambda self: _get("index"))
    wide = property(lambda self: _get("wide"))
    drill = property(lambda self: _get("drill"))
    sensor = property(lambda self: _get("sensor"))
    irrigation = property(lambda self: _get("irrigation"))
    crates_per_row = property(lambda self: _get("crates_per_row"))
    greenhouse = property(lambda self: _get("greenhouse"))
    @property
    def rows(self):
        return [_Row(i) for i in range(_get("count"))]
    def has_ripe(self, crop=None):
        return any(r.is_ready and (crop is None or r.crop == crop) for r in self.rows)
    needs_water = property(lambda self: any(r.needs_water for r in self.rows))
    has_soil = property(lambda self: any(r.state == RowState.Soil for r in self.rows))
    has_tilled = property(lambda self: any(r.state == RowState.Tilled for r in self.rows))
class _FieldPlan:
    def __init__(self, index):
        self.index = index
    name = property(lambda self: _get("field_name", self.index))
    scheduled = property(lambda self: _get("field_scheduled", self.index))
    @property
    def priority(self):
        return _get("field_priority", self.index)
    @priority.setter
    def priority(self, value):
        if type(value) != int or not 1 <= value <= 99:
            raise ValueError("Choose a whole number from 1 to 99 for priority.")
        _send("priority", _json.dumps([self.index, value]))
    def has_ripe(self, crop=None):
        return _get("field_has_ripe", _json.dumps([self.index, None if crop is None else str(crop)]))
    needs_water = property(lambda self: _get("field_needs_water", self.index))
    has_soil = property(lambda self: _get("field_has_soil", self.index))
    has_tilled = property(lambda self: _get("field_has_tilled", self.index))
    def run_plan(self):
        _send("run_field", self.index)
        return _get("job_result")
class _Fields:
    def get(self, index):
        if type(index) != int or not 0 <= index < _get("field_count"):
            raise ValueError("Choose an owned field from fields.all.")
        return _FieldPlan(index)
    @property
    def all(self):
        return [_FieldPlan(i) for i in range(_get("field_count"))]
    def __getattr__(self, name):
        for item in self.all:
            if item.name.split()[0].lower() == name:
                return item
        raise AttributeError("Choose an owned field from fields.all.")
class _MachinePlan:
    def __init__(self, unit):
        self.id = unit["id"]
        self.name = unit["name"]
        self.kind = unit["kind"]
        self.model = unit["model"]
        self.field = unit["field"]
        self.scripts = unit["scripts"]
        self.script_ids = unit["scriptIds"]
    fuel = property(lambda self: _get("unit_fuel", self.id))
    minutes_left = property(lambda self: _get("unit_minutes_left", self.id))
    def run(self, script, crop=None, at=None):
        if type(script) != str or not script.strip():
            raise ValueError("Choose a saved machine script by name or ID.")
        request = [self.kind, self.id, script]
        if at is not None:
            if type(at) != str:
                raise ValueError("Choose a start time like 09:30.")
            if crop is None:
                crop = Crop.Wheat
        if crop is not None:
            if type(crop) != str:
                raise ValueError("Choose Crop.Wheat or another crop from the Crops panel.")
            request.append(crop)
        if at is not None:
            request.append(at)
        _send("run_machine", _json.dumps(request))
        return _get("job_result")
class _Machines:
    @property
    def all(self):
        return [_MachinePlan(unit) for unit in _json.loads(_get("machines"))]
    @property
    def tractors(self):
        return [unit for unit in self.all if unit.kind == "tractor"]
    @property
    def harvesters(self):
        return [unit for unit in self.all if unit.kind == "harvester"]
    def _select(self, kind, name):
        if type(name) != str:
            raise ValueError("Choose a machine by name or ID.")
        return _MachinePlan(_json.loads(_get(kind + "_info", name)))
    def tractor(self, name=""):
        return self._select("tractor", name)
    def harvester(self, name):
        return self._select("harvester", name)
class _Job:
    crop = property(lambda self: _get("job_crop"))
class _Machine:
    id = property(lambda self: _get("machine_id"))
    name = property(lambda self: _get("machine_name"))
    kind = property(lambda self: _get("machine_kind"))
    fuel = property(lambda self: _get("machine_fuel"))
    minutes_left = property(lambda self: _get("machine_minutes_left"))
    metres = property(lambda self: _get("machine_metres"))
    tank = property(lambda self: _get("machine_tank"))
def _row_index(row):
    if not isinstance(row, _Row) or type(row.index) != int:
        raise ValueError("Choose a row in field.rows.")
    return row.index
def _harvester_value(what):
    if _get("machine_kind") != "harvester":
        raise ValueError("Read harvester details in a harvester script.")
    return _get(what)
class _Spot:
    def __init__(self, number):
        self.number = number
    def __repr__(self):
        return "Spot " + str(self.number)
    def __eq__(self, other):
        return isinstance(other, _Spot) and other.number == self.number
    def __ne__(self, other):
        return not self.__eq__(other)
    def _read(self):
        return _json.loads(_get("parking"))[self.number - 1]
    tool = property(lambda self: self._read()[1])
    machine = property(lambda self: self._read()[2])
    is_free = property(lambda self: self._read()[1:] == [None, None])
def _spot(number):
    return _Spot(number) if number else None
def _spot_number(spot):
    if isinstance(spot, _Spot):
        return spot.number
    if type(spot) is int and spot > 0:
        return spot
    raise ValueError("Choose a parking spot, such as parking.get(1).")
def _go(spot):
    number = _spot_number(spot)
    if _get("tractor_spot") != number:
        _send("park", number)
class _Parking:
    all = property(lambda self: [_Spot(s[0]) for s in _json.loads(_get("parking"))])
    def get(self, number):
        count = len(_json.loads(_get("parking")))
        if type(number) is not int or not 1 <= number <= count:
            raise ValueError("Choose a parking spot from 1 to " + str(count) + ".")
        return _Spot(number)
class _Harvester:
    spot = property(lambda self: _spot(_harvester_value("harvester_spot")))
    position = property(lambda self: _position("harvester_position"))
    row = property(lambda self: _Row(_get("harvester_row")))
    route = property(lambda self: _get("harvester_route").split(","))
    route_minutes = property(lambda self: _get("harvester_route_minutes"))
    model = property(lambda self: _get("harvester_model"))
    fuel_per_pass = property(lambda self: _get("harvester_fuel_per_pass"))
    pass_minutes = property(lambda self: _get("harvester_pass_minutes"))
    travel_minutes = property(lambda self: _get("harvester_travel_minutes"))
    is_parked = property(lambda self: _get("harvester_in_garage"))
    in_garage = property(lambda self: _get("harvester_in_garage"))
    in_field = property(lambda self: not _get("harvester_in_garage"))
    def drive_to_field(self):
        if _get("harvester_in_garage"):
            _send("drive_harvester")
    def park(self, spot=None):
        if spot is not None:
            _send("park_harvester", _spot_number(spot))
        elif not _get("harvester_in_garage"):
            _send("park_harvester")
    def move(self, target):
        if isinstance(target, _Spot):
            _send("park_harvester", target.number)
        elif isinstance(target, _Row):
            if _get("harvester_in_garage") or target.index != self.row.index:
                _send("move_harvester", target.index)
        elif target in (Direction.Right, Direction.Left, Direction.Up, Direction.Down):
            _send("move_harvester", target)
        else:
            raise ValueError("Choose Direction.Right, Direction.Left, Direction.Up, Direction.Down or a row.")
    def work(self, row=None):
        _send("work_harvester", "current" if row is None else _row_index(row))
    def can_work(self, row=None):
        return _get("harvester_can_work", _get("harvester_row") if row is None else _row_index(row))
    crops = property(lambda self: _json.loads(_harvester_value("machine_crops")))
    fuel = property(lambda self: _harvester_value("machine_fuel"))
    minutes_left = property(lambda self: _harvester_value("machine_minutes_left"))
    metres = property(lambda self: _harvester_value("machine_metres"))
    def can_harvest(self, row):
        return _get("can_harvest", _row_index(row))
    def harvest(self, rows):
        if not isinstance(rows, (list, tuple)):
            rows = [rows]
        _send("harvest_rows", _json.dumps([_row_index(row) for row in rows]))
        return _get("job_result")
# MicroPython's int operators don't unwrap an int subclass on the right.
def _column(value):
    return int(value) if type(value) is _Position else value
class _Position(int):
    def __str__(self):
        if self.row is None:
            return "Garage"
        return "R" + str(self.row + 1) + " C" + str(self.column)
    def __radd__(self, other): return other + int(self)
    def __rsub__(self, other): return other - int(self)
    def __rmul__(self, other): return other * int(self)
    def __rtruediv__(self, other): return other / int(self)
    def __rfloordiv__(self, other): return other // int(self)
    def __rmod__(self, other): return other % int(self)
    def __lt__(self, other): return int(self) < _column(other)
    def __le__(self, other): return int(self) <= _column(other)
    def __gt__(self, other): return int(self) > _column(other)
    def __ge__(self, other): return int(self) >= _column(other)
def _position(what):
    data = _json.loads(_get(what))
    result = _Position(data["column"] or 0)
    for key in data:
        setattr(result, key, data[key])
    return result
class _Tractor:
    position = property(lambda self: _position("position"))
    route_minutes = property(lambda self: _get("route_minutes"))
    route = property(lambda self: _get("route").split(","))
    row = property(lambda self: _Row(_get("tractor_row")))
    def move(self, target):
        if isinstance(target, _Spot):
            _go(target)
        elif isinstance(target, _Row):
            if self.in_garage or target.index != self.row.index:
                _send("move", target.index)
        elif target in (Direction.Right, Direction.Left, Direction.Up, Direction.Down):
            _send("move", target)
        else:
            raise ValueError("Choose Direction.Right, Direction.Left, Direction.Up, Direction.Down or a row.")
    tool = property(lambda self: _get("tool") or None)
    spot = property(lambda self: _spot(_get("tractor_spot")))
    is_parked = property(lambda self: _get("in_garage"))
    model = property(lambda self: _get("model"))
    fuel = property(lambda self: _get("fuel"))
    fuel_per_pass = property(lambda self: _get("fuel_per_pass"))
    attach_minutes = property(lambda self: _get("attach_minutes"))
    pass_minutes = property(lambda self: _get("pass_minutes"))
    in_garage = property(lambda self: _get("in_garage"))
    change_minutes = property(lambda self: _get("change_minutes"))
    in_field = property(lambda self: not self.in_garage)
    travel_minutes = property(lambda self: _get("travel_minutes"))
    def shuttle(self, crop, count):
        _send("shuttle", count, crop)
    def drive_to_field(self):
        if self.in_garage:
            _send("drive")
    def park(self, spot=None):
        if spot is not None:
            _go(spot)
        elif not self.in_garage:
            _send("park")
    def attach(self, tool=None):
        _send("attach", "" if tool is None else tool)
    def detach(self, tool=None):
        _send("detach", "" if tool is None else tool)
    def work(self, row=None, crop=Crop.Wheat):
        _send("work", "current" if row is None else row.index, crop)
    def work_pair(self, row=None, crop=Crop.Wheat):
        _send("work", (self.row if row is None else row).index, crop, True)
    def can_work(self, row=None, crop=Crop.Wheat, pair=False):
        return _can_work((self.row if row is None else row).index, str(crop), pair)
    def _use(self, tool, row, crop=Crop.Wheat, care=""):
        if self.tool != tool:
            name = "Attachment." + tool[0].upper() + tool[1:]
            _get("wrong_tool", tool)
            raise ValueError("Call tractor.park(), tractor.attach(" + name + ") and tractor.drive_to_field() before working.")
        _send("work", row.index, crop, care=care)
    def cultivate(self, row):
        self._use(Attachment.Cultivator, row)
    def plant(self, row, crop=Crop.Wheat):
        if row.state == RowState.Soil and not _get("drill"):
            raise ValueError("Cultivate the row first, then park, attach the seeder and drive back.")
        self._use(Attachment.Seeder, row, crop)
    def harvest(self, row):
        if _get("role"):
            raise ValueError("A tractor cannot harvest. Run a compatible harvester script from a field plan.")
        self._use(Attachment.Harvester, row)
    def water(self, row):
        self._use(Attachment.Sprayer, row)
    def fertilize(self, row):
        self._use(Attachment.Sprayer, row, care="fertilize")
    def weed(self, row):
        self._use(Attachment.Sprayer, row, care="weed")
    def clear(self, row):
        self._use(Attachment.Cultivator, row, care="clear")
class _Farm:
    events = property(lambda self: [_Event(values) for values in _json.loads(_get("events"))])
    def event_tonight(self, kind):
        return _get("event_tonight", str(kind))
    can_deliver_rush = property(lambda self: _get("can_deliver_rush"))
    def deliver_rush(self):
        _send("rush")
    upkeep = property(lambda self: _get("upkeep"))
    def discount(self, item):
        return _get("discount", str(item))
    net_today = property(lambda self: _get("net_today"))
    farm_count = property(lambda self: _get("farm_count"))
    local_left = property(lambda self: _get("local_left"))
    haul_left = property(lambda self: _get("haul_left"))
    auto_haul = property(lambda self: _get("auto_haul"))
    def demand(self, item):
        return _get("demand", str(item))
    def margin(self, crop):
        return _get("margin", str(crop))
    def local_stock(self, crop):
        return _get("local_stock", str(crop))
    def haul_limit(self, crop):
        return _get("haul_limit", str(crop))
    def sowing_need(self, crop):
        return _get("sowing_need", str(crop))
    def ready_for(self, buyer):
        return _get("ready_for", str(buyer))
    def set_route(self, auto):
        if type(auto) != bool:
            raise ValueError("Use True or False to change a route.")
        _send("route", int(auto))
    def haul(self, crop, count):
        _send("haul", count, crop)
    def collect(self):
        _send("collect")
    balance = property(lambda self: _get("balance"))
    day = property(lambda self: _get("day"))
    season = property(lambda self: _get("season_number"))
    rules = property(lambda self: [r for r in _get("rules").split(",") if r])
    code_limit = property(lambda self: _get("code_limit") or None)
    def has_rule(self, rule):
        return _get("has_rule", str(rule))
    def water_use(self, crop):
        return _get("water_use", str(crop))
    minutes_left = property(lambda self: _get("minutes_left"))
    storage_left = property(lambda self: _get("storage_left"))
    storage_percent = property(lambda self: _get("storage_percent"))
    buyer = property(lambda self: _get("buyer") or None)
    def supplied(self, buyer):
        return _get("supplied", str(buyer))
    has_computer = property(lambda self: _get("has_computer"))
    orders = property(lambda self: [_Order(values) for values in _json.loads(_get("orders"))])
    def can_accept(self, buyer):
        return _get("can_accept", str(buyer))
    def accept(self, buyer):
        _send("accept", buyer)
    def cancel(self):
        _send("cancel")
    can_deliver = property(lambda self: _get("can_deliver"))
    due = property(lambda self: _get("due") or None)
    def in_season(self, crop):
        return _get("in_season", str(crop))
    def affordable_rows(self, crop):
        return _get("affordable_rows", str(crop))
    def harvest(self, crop):
        _send("dispatch", crop)
    def can_plant(self, crop):
        return _get("can_plant", str(crop))
    def expiring_tonight(self, item):
        return _get("expiring_tonight", str(item))
    def expires(self, crop):
        return _get("expires", str(crop)) or None
    def stock(self, crop):
        return _get("stock", str(crop))
    def surplus(self, crop):
        return _get("surplus", str(crop))
    def price(self, crop, days_ahead=0):
        return _get("price", str(crop), days_ahead if type(days_ahead) in (int, float) else -1)
    def need(self, crop):
        return _get("need", str(crop))
    def shortage(self, crop):
        return _get("shortage", str(crop))
    def sow_by(self, crop):
        day = _get("sow_by", str(crop))
        return None if day == "" else day
    def unlocked(self, crop):
        return _get("unlocked", str(crop))
    truck_left = property(lambda self: _get("truck_left"))
    def target(self, item):
        return _get("target", str(item))
    def has_plant(self, product):
        return _get("has_plant", str(product))
    def can_build(self, product):
        return _get("can_build", str(product))
    def build(self, product):
        _send("build", product)
    def ship_limit(self, crop):
        return _get("ship_limit", str(crop))
    def ship(self, crop, batches):
        _send("ship", batches, crop)
    def in_transit(self, product):
        return _get("in_transit", str(product))
    def inputs(self, product):
        return _get("inputs", str(product))
    def processing(self, product):
        return _get("processing", str(product))
    def space(self, product):
        return _get("space", str(product))
    def process_limit(self, product):
        return _get("process_limit", str(product))
    def process(self, product, batches):
        _send("process", batches, product)
    def sell(self, crop, count):
        _send("sell", count, crop)
    def deliver(self):
        _send("deliver")
    def buy(self, item):
        _send("buy", item)
    def has_harvester(self, crop):
        return _get("has_harvester", str(crop))
    def can_buy_harvester(self, crop):
        return _get("can_buy_harvester", str(crop))
    def buy_harvester(self, crop):
        _send("buy_harvester", crop)
    def expand(self):
        self.buy(Gear.Expand)
    def upgrade(self):
        self.buy(Gear.Turbo)
    def sleep(self, days=1):
        if type(days) != int or not 1 <= days <= 30:
            raise ValueError("Wait between 1 and 30 days.")
        for day in range(days):
            _send("wait", 1)
    wait = sleep
def _print(*words, sep=" "):
    _send("print", sep.join(str(x) for x in words))
def _plain(value, depth=1):
    if depth > 16:
        raise ValueError("Memory accepts at most 16 levels.")
    if type(value) == dict:
        for key in value:
            if type(key) != str:
                raise ValueError("Use string keys in memory.")
            _plain(value[key], depth + 1)
    elif type(value) == list:
        for item in value:
            _plain(item, depth + 1)
    elif type(value) == float and not _isfinite(value):
        raise ValueError("Memory needs finite numbers.")
    elif type(value) not in (int, float, str, bool, _Position):
        raise ValueError("Memory needs plain data.")
class _Memory:
    def get(self, key, fallback=None):
        if type(key) != str:
            raise ValueError("Use a string memory key.")
        raw = _get("memory", key)
        return _json.loads(raw) if raw else fallback
    def set(self, key, value):
        if type(key) != str:
            raise ValueError("Use a string memory key.")
        _plain(value)
        _send("memory", _json.dumps([key, value]))
def _env():
    return {
        "memory": _Memory(), "weather": _Weather(), "field": _Field(), "tractor": _Tractor(), "farm": _Farm(), "print": _print, "_mark": _mark,
        "fields": _Fields(), "machines": _Machines(), "machine": _Machine(), "job": _Job(), "harvester": _Harvester(), "parking": _Parking(),
        ${namespaces.map(([name]) => `"${name}": ${name}()`).join(', ')}
    }
# A farm plan can call a field plan which calls another MicroPython script.
# Share the farm bridge, but never leak user variables or the last marked line.
def _execute(source, scope):
    original = _line
    _mark(0)
    try:
        exec(source, scope)
        entry = scope.get("run")
        if callable(entry) and _get("role") == "machine":
            # The top-level script has returned. Its entry point starts a new stack.
            if "_depth" in scope:
                scope["_depth"][0] = -1
            entry(_get("job_crop"))
    finally:
        _mark(original)
`

const inspector = `
from _bridge import _snapshot
_labels = ${JSON.stringify(constantNames)}
_tracing = True
def _show(x, depth=0):
    t = type(x)
    if t is _Spot:
        return repr(x)
    if t is _Row:
        return "Row(" + str(x.index) + ")"
    if t is _Position:
        return "Position(row=" + str(x.row) + ", column=" + str(x.column) + ")"
    if t is _Size:
        return "Size(rows=" + str(x.rows) + ", columns=" + str(x.columns) + ")"
    if t is str:
        return _labels.get(x) or repr(x[:80]) + ("…" if len(x)>80 else "")
    if x is None or t is bool or t is float:
        return str(x)
    if t is int:
        return str(x) if -10**60 < x < 10**60 else "<large integer>"
    if t is list or t is tuple or t is dict:
        if depth >= 3:
            return "…"
        parts = []
        for item in x:
            if len(parts) == 5:
                parts.append("…")
                break
            if t is dict:
                parts.append(_show(item, depth+1) + ": " + _show(x[item], depth+1))
            else:
                parts.append(_show(item, depth+1))
        a,b = ("{","}") if t is dict else ("[","]")
        return (a + ", ".join(parts) + b)[:240]
    return "<object>"
def _inspector():
    depth = [0]
    def frame(fn):
        def call(*args, **kwargs):
            depth[0] += 1
            try:
                return fn(*args, **kwargs)
            finally:
                depth[0] -= 1
        return call
    def trace(line, fn, reads):
        _trace(line, fn, reads, depth[0])
    return {"_trace": trace, "_frame": frame, "_depth": depth}
def _trace(line, fn, reads, depth):
    global _tracing
    if not _tracing:
        return
    pairs = []
    for key in reads:
        try:
            pairs.append([key, _show(reads[key]())])
        except:
            pass
    _tracing = _snapshot(line, fn, _json.dumps([depth, pairs]))
`

export interface Runtime {
  registerJsModule(name: string, values: object): void
  runPython(code: string): unknown
}
// The innermost user frame also identifies failures inside if/for conditions,
// where no command has run yet. Skip the built-in farm helpers in <stdin>.
function scriptError(trace: string, replay?: string) {
  const frame = [...trace.matchAll(/File "<string>", line (\d+)/g)].at(-1)
  let line = Number(frame?.[1])
  if (line && replay) {
    line -= replay
      .split('\n')
      .slice(0, line)
      .filter((s) => s.trim() === '@_frame').length
  }
  const message = trace.trim().split('\n').at(-1)?.slice(0, 200) || 'Script failed.'
  return (line ? 'Line ' + line + ' · ' : '') + message
}

export function pythonRunner(mp: Runtime): Runner {
  let source = ''
  let installed: Bridge | undefined
  return (code, bridge) => {
    source = code
    if (installed !== bridge) {
      mp.registerJsModule('_bridge', {
        _source: () => source,
        _snapshot: bridge.trace ?? (() => false),
        _read: bridge.read,
        _emit: bridge.emit,
        _can_work: bridge.canWork,
      })
      mp.runPython(library)
      if (bridge.trace) mp.runPython(inspector)
      installed = bridge
    }
    try {
      mp.runPython(
        bridge.trace
          ? '_execute(_source(), dict(_env(), **_inspector()))'
          : '_execute(_source(), _env())',
      )
    } catch (error) {
      throw Error(scriptError(String(error), bridge.trace ? code : undefined))
    }
  }
}

export function compile(mp: Runtime, source: string, state: Farm, options: RunOptions = {}) {
  return compilePlan({ python: pythonRunner(mp) }, source, state, options)
}
