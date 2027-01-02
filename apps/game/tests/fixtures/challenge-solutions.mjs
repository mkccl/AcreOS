// One solution per medal, challenge and language. Each must earn exactly that
// medal, which proves that every limit is reachable and that the tiers differ.
// The bronze and silver scripts show typical unoptimized approaches.

const py = {
  // One row per pass.
  single: `def each(crop=Crop.Wheat):
    tractor.drive_to_field()
    for row in field.rows:
        tractor.move(row)
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work(row, crop)
`,
  change: `def change(tool):
    tractor.park()
    tractor.attach(tool)
`,
}
const ts = {
  single: `function each(crop: Crop = Crop.Wheat) {
  tractor.driveToField();
  for (const row of field.rows) {
    tractor.move(row);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.work(row, crop);
    }
  }
}
`,
  change: `function change(tool: Attachment) {
  tractor.park();
  tractor.attach(tool);
}
`,
}

// Two rows per pass, with the implement and crop chosen per job.
const pyPairs = `def job(tool, crop=Crop.Wheat, start=0, end=6, step=2):
    tractor.park()
    tractor.attach(tool)
    tractor.drive_to_field()
    for i in range(start, end, step):
        tractor.move(field.rows[i])
        for way in tractor.route:
            tractor.move(way)
            tractor.work_pair(crop=crop)
`
const tsPairs = `function job(tool: Attachment, crop: Crop = Crop.Wheat, start = 0, end = 6, step = 2) {
  tractor.park();
  tractor.attach(tool);
  tractor.driveToField();
  for (let i = start; i < end; i += step) {
    tractor.move(field.rows[i]);
    for (const way of tractor.route) {
      tractor.move(way);
      tractor.workPair(tractor.row, crop);
    }
  }
}
`

const pyPass = (row) => `tractor.move(field.rows[${row}])
for direction in tractor.route:
    tractor.move(direction)
    tractor.work_pair()
`
const tsPass = (row) => `tractor.move(field.rows[${row}]);
for (const direction of tractor.route) {
  tractor.move(direction);
  tractor.workPair();
}
`

export const solutions = {
  'first-furrows': {
    bronze: { python: py.single + 'each()', typescript: ts.single + 'each();' },
    // Wide passes, but copied instead of looped.
    silver: {
      python: 'tractor.drive_to_field()\n' + [0, 2, 4].map(pyPass).join(''),
      typescript: 'tractor.driveToField();\n' + [0, 2, 4].map(tsPass).join(''),
    },
    gold: {
      python: `tractor.drive_to_field()
for i in range(0, 6, 2):
    tractor.move(field.rows[i])
    for direction in tractor.route:
        tractor.move(direction)
        tractor.work_pair()`,
      typescript: `tractor.driveToField();
for (let i = 0; i < 6; i += 2) {
  tractor.move(field.rows[i]);
  for (const direction of tractor.route) {
    tractor.move(direction);
    tractor.workPair();
  }
}`,
    },
  },
  'dry-spell': {
    bronze: { python: py.single + 'each()', typescript: ts.single + 'each();' },
    silver: {
      python: `tractor.drive_to_field()
for row in field.rows:
    if row.needs_water:
        tractor.move(row)
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work(row)`,
      typescript: `tractor.driveToField();
for (const row of field.rows) {
  if (row.needsWater) {
    tractor.move(row);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.work(row);
    }
  }
}`,
    },
    gold: {
      python: `tractor.drive_to_field()
for row in field.rows:
    if row.needs_water:
        tractor.move(row)
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work_pair()`,
      typescript: `tractor.driveToField();
for (const row of field.rows) {
  if (row.needsWater) {
    tractor.move(row);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.workPair();
    }
  }
}`,
    },
  },
  turnaround: {
    bronze: {
      python:
        py.single +
        py.change +
        `each()
change(Attachment.Cultivator)
each()
change(Attachment.Seeder)
each()`,
      typescript:
        ts.single +
        ts.change +
        `each();
change(Attachment.Cultivator);
each();
change(Attachment.Seeder);
each();`,
    },
    silver: {
      python: py.single + py.change + 'each()\nchange(Attachment.Seeder)\neach()',
      typescript: ts.single + ts.change + 'each();\nchange(Attachment.Seeder);\neach();',
    },
    gold: {
      python: `for tool in Attachment.Harvester, Attachment.Seeder:
    tractor.park()
    tractor.attach(tool)
    tractor.drive_to_field()
    for i in range(0, 6, 2):
        tractor.move(field.rows[i])
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work_pair()`,
      typescript: `for (const tool of [Attachment.Harvester, Attachment.Seeder]) {
  tractor.park();
  tractor.attach(tool);
  tractor.driveToField();
  for (let i = 0; i < 6; i += 2) {
    tractor.move(field.rows[i]);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.workPair();
    }
  }
}`,
    },
  },
  'corn-clock': {
    // Never waters, so the corn stalls until it rains.
    bronze: {
      python:
        py.single +
        py.change +
        `each(Crop.Corn)
change(Attachment.Harvester)
while not field.rows[0].is_ready:
    farm.wait()
each()`,
      typescript:
        ts.single +
        ts.change +
        `each(Crop.Corn);
change(Attachment.Harvester);
while (!field.rows[0].isReady) farm.wait();
each();`,
    },
    silver: {
      python:
        py.single +
        py.change +
        `each(Crop.Corn)
farm.wait(2)
change(Attachment.Sprayer)
each()
farm.wait()
change(Attachment.Harvester)
each()`,
      typescript:
        ts.single +
        ts.change +
        `each(Crop.Corn);
farm.wait(2);
change(Attachment.Sprayer);
each();
farm.wait();
change(Attachment.Harvester);
each();`,
    },
    gold: {
      python: `for tool in Attachment.Seeder, Attachment.Sprayer, Attachment.Harvester:
    tractor.park()
    tractor.attach(tool)
    tractor.drive_to_field()
    for i in range(0, 6, 2):
        tractor.move(field.rows[i])
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work_pair(crop=Crop.Corn)
    if tool != Attachment.Harvester:
        farm.wait(2 if tool == Attachment.Seeder else 1)`,
      typescript: `for (const tool of [Attachment.Seeder, Attachment.Sprayer, Attachment.Harvester]) {
  tractor.park();
  tractor.attach(tool);
  tractor.driveToField();
  for (let i = 0; i < 6; i += 2) {
    tractor.move(field.rows[i]);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.workPair(tractor.row, Crop.Corn);
    }
  }
  if (tool !== Attachment.Harvester) farm.wait(tool === Attachment.Seeder ? 2 : 1);
}`,
    },
  },
  'read-the-soil': {
    bronze: {
      python:
        py.single +
        py.change +
        'each(Crop.Oats)\nfarm.wait(2)\nchange(Attachment.Harvester)\neach()',
      typescript:
        ts.single +
        ts.change +
        'each(Crop.Oats);\nfarm.wait(2);\nchange(Attachment.Harvester);\neach();',
    },
    // Only loam, one row per pass.
    silver: {
      python: `def loam():
    tractor.drive_to_field()
    for row in field.rows:
        if row.soil == "loam":
            tractor.move(row)
            for direction in tractor.route:
                tractor.move(direction)
                tractor.work(row, Crop.Oats)
loam()
farm.wait(2)
tractor.park()
tractor.attach(Attachment.Harvester)
loam()`,
      typescript: `function loam() {
  tractor.driveToField();
  for (const row of field.rows) {
    if (row.soil === "loam") {
      tractor.move(row);
      for (const direction of tractor.route) {
        tractor.move(direction);
        tractor.work(row, Crop.Oats);
      }
    }
  }
}
loam();
farm.wait(2);
tractor.park();
tractor.attach(Attachment.Harvester);
loam();`,
    },
    // Three pairs of a loam row and its neighbour yield 3 × (3 + 1) crates.
    gold: {
      python: `def oats():
    tractor.drive_to_field()
    for i in range(0, 9, 3):
        tractor.move(field.rows[i])
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work_pair(crop=Crop.Oats)
oats()
farm.wait(2)
tractor.park()
tractor.attach(Attachment.Harvester)
oats()`,
      typescript: `function oats() {
  tractor.driveToField();
  for (let i = 0; i < 9; i += 3) {
    tractor.move(field.rows[i]);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.workPair(tractor.row, Crop.Oats);
    }
  }
}
oats();
farm.wait(2);
tractor.park();
tractor.attach(Attachment.Harvester);
oats();`,
    },
  },
  'crop-relay': {
    // One crop after the other.
    bronze: {
      python:
        pyPairs +
        `for crop in Crop.Wheat, Crop.Carrot, Crop.Corn:
    job(Attachment.Seeder, crop)
    while not field.rows[0].is_ready:
        farm.wait()
    job(Attachment.Harvester)`,
      typescript:
        tsPairs +
        `for (const crop of [Crop.Wheat, Crop.Carrot, Crop.Corn]) {
  job(Attachment.Seeder, crop);
  while (!field.rows[0].isReady) farm.wait();
  job(Attachment.Harvester);
}`,
    },
    // Corn and carrots grow together, but the wheat waits for both.
    silver: {
      python:
        pyPairs +
        `job(Attachment.Seeder, Crop.Corn)
job(Attachment.Seeder, Crop.Carrot, 6, 12)
farm.wait(2)
job(Attachment.Sprayer)
farm.wait()
job(Attachment.Harvester, end=12)
job(Attachment.Seeder)
farm.wait()
job(Attachment.Harvester)`,
      typescript:
        tsPairs +
        `job(Attachment.Seeder, Crop.Corn);
job(Attachment.Seeder, Crop.Carrot, 6, 12);
farm.wait(2);
job(Attachment.Sprayer);
farm.wait();
job(Attachment.Harvester, Crop.Wheat, 0, 12);
job(Attachment.Seeder);
farm.wait();
job(Attachment.Harvester);`,
    },
    // Wheat takes over the carrot rows while the corn finishes.
    gold: {
      python:
        pyPairs +
        `job(Attachment.Seeder, Crop.Corn)
job(Attachment.Seeder, Crop.Carrot, 6, 12)
farm.wait(2)
job(Attachment.Sprayer)
job(Attachment.Harvester, start=6, end=12)
job(Attachment.Seeder, start=6, end=12)
farm.wait()
job(Attachment.Harvester, end=12)`,
      typescript:
        tsPairs +
        `job(Attachment.Seeder, Crop.Corn);
job(Attachment.Seeder, Crop.Carrot, 6, 12);
farm.wait(2);
job(Attachment.Sprayer);
job(Attachment.Harvester, Crop.Wheat, 6, 12);
job(Attachment.Seeder, Crop.Wheat, 6, 12);
farm.wait();
job(Attachment.Harvester, Crop.Wheat, 0, 12);`,
    },
  },
}
