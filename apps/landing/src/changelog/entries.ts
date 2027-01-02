// Player-facing changelog shown at /changelog on the landing site. The game reads
// the same entries to mark unread updates. See AGENTS.md for when to add an entry.
//
// Add each update as a new entry at the top. The page groups entries by date and
// lists `scripts`, then `features`, then `fixes`. Wrap code in backticks.

export const changelogPages = [
  '/',
  '/learn',
  '/practice',
  '/challenges',
  '/debug',
  '/demo',
  '/models',
] as const

export type ChangelogLink =
  // A page in the game.
  | { label: string; to: (typeof changelogPages)[number] }
  // Path from the repository root, optionally with an #anchor.
  | { label: string; doc: string }

export type ChangelogItem = { text: string; link?: ChangelogLink }

export type ChangelogEntry = {
  // Browsers remember seen entries by id. Keep it unchanged once published.
  id: string
  // YYYY-MM-DD
  date: string
  summary?: string
  // Changes that can break or alter saved scripts, and what players should do.
  scripts?: ChangelogItem[]
  features?: ChangelogItem[]
  fixes?: ChangelogItem[]
}

export const changelog: ChangelogEntry[] = [
  {
    id: 'coach-inspection-and-debug-presets',
    date: '2027-01-02',
    features: [
      {
        text: 'The Gemini coach now shows each step while checking your run, and What Gemini inspected lists the script, rows, called scripts, field snapshot, and simulator test result.',
        link: { label: 'How the coach works', doc: 'README.md#how-the-coach-works' },
      },
      {
        text: 'The debug demo now has three silent harvest bugs in Python and TypeScript, and Restore previous script in the console undoes an applied fix.',
        link: { label: 'Try the debug demo', to: '/debug' },
      },
      {
        text: 'Guests can now run up to six live Gemini diagnoses a day across the debug demo and the first three coding practice exercises without signing in.',
        link: { label: 'Open coding practice', to: '/practice' },
      },
    ],
    fixes: [
      {
        text: 'Stopping a live Gemini request in the debug demo now finishes testing the saved example fix so Review fix stays available.',
      },
    ],
  },
  {
    id: 'adaptive-coding-course',
    date: '2027-01-02',
    features: [
      {
        text: 'Learn to code is a new course in six concepts. Gemini designs your next exercise around your last mistake, and the simulator checks it before you see it.',
        link: { label: 'Start the course', to: '/learn' },
      },
    ],
  },
  {
    id: 'script-autosave',
    date: '2027-01-02',
    scripts: [
      {
        text: 'Scripts now save as you type, and other scripts and schedules run your latest edits. Unsaved edits you left behind are saved too, so check your scheduled scripts before the next morning.',
        link: { label: 'Working with multiple files', doc: 'README.md#work-with-multiple-files' },
      },
      {
        text: 'A script that is empty or has a syntax error now stops with an error when another script or a schedule runs it. Fix the script or turn off its schedule.',
      },
    ],
    features: [
      {
        text: 'When a called script fails, the error explains what to do and lets you open that script directly. The error panel under the editor also shows the message.',
      },
    ],
  },
  {
    id: 'sleep-after-planting',
    date: '2027-01-02',
    features: [
      {
        text: 'The tutorial now shows how to start the next morning with `farm.sleep()` after planting your first wheat. Use `farm.sleep(3)` to skip three nights, or keep using `farm.wait()` in existing scripts.',
        link: { label: 'First delivery', doc: 'README.md#first-delivery' },
      },
    ],
  },
  {
    id: 'harvester-driving-commands',
    date: '2027-01-02',
    features: [
      {
        text: 'Harvester scripts can now drive like tractor scripts. Use `harvester.drive_to_field()` (`harvester.driveToField()` in TypeScript), `harvester.move`, `harvester.work()` and `harvester.park()` to harvest one section at a time.',
        link: { label: 'Drive a harvester', doc: 'docs/fleet-plans.md#drive-a-harvester' },
      },
      {
        text: 'The API reference on your farm now always mentions the `harvester` object, and new harvester scripts start with a few of its commands.',
      },
    ],
  },
  {
    id: 'gemini-coach-in-practice',
    date: '2027-01-02',
    features: [
      {
        text: 'The Gemini coach is now available in coding practice. It tests each suggested fix against the exercise goal and shows your progress before and after.',
        link: { label: 'Open coding practice', to: '/practice' },
      },
      {
        text: 'Without Gemini, the coach in practice shows the feedback from your last attempt and the hints for that exercise.',
      },
    ],
  },
  {
    id: 'coach-tests-fixes',
    date: '2027-01-02',
    features: [
      {
        text: 'The Gemini coach now tests each suggested fix on a copy of your farm and shows what it does. If the fix fails, Gemini gets one more try.',
        link: { label: 'How fixes are tested', doc: 'README.md#tested-fixes' },
      },
      {
        text: 'The coach also warns you when a fix adds purchases, sales, contract changes, deliveries or time advances.',
      },
    ],
  },
  {
    id: 'automation-demo-fleet-plans',
    date: '2027-01-02',
    features: [
      {
        text: 'The automation demo now shows a mid-game farm with six specialty crops, an oil press and a textile mill. Python and TypeScript field plans coordinate harvesters and tractors to fill an order from the Growers’ co-op.',
        link: { label: 'Try the automation demo', to: '/demo' },
      },
    ],
  },
  {
    id: 'gemini-guest-access',
    date: '2027-01-02',
    features: [
      {
        text: 'The debug demo now leads with a live Gemini diagnosis, and you can try three a day without signing in.',
        link: { label: 'Try the debug demo', to: '/debug' },
      },
      {
        text: 'After you ask for a diagnosis and then sign in or confirm access, Gemini starts on it right away. The farm tutorial and Field guide now introduce the Gemini coach.',
      },
    ],
  },
  {
    id: 'computer-and-fleet-examples',
    date: '2027-01-02',
    features: [
      {
        text: 'The new Farm computer example picks the best-paying order your field can fill and skips recurring orders. Find it under Example scripts.',
        link: { label: 'Read about the Farm computer', doc: 'README.md#buy-the-farm-computer' },
      },
      {
        text: 'New machine scripts and plans can start from an example. The wheat rotation example adds the jobs it needs, and Ripe fields first uses the Farm computer to decide which field goes first.',
        link: { label: 'Read about machine scripts and plans', doc: 'docs/fleet-plans.md' },
      },
    ],
  },
  {
    id: 'coach-knows-script-roles',
    date: '2027-01-02',
    features: [
      {
        text: 'The Gemini coach now knows whether it is checking a tractor job, a harvester job or a plan, and reads the saved scripts yours calls. A fix for a called script opens in that file as an unsaved draft.',
        link: { label: 'How the coach works', doc: 'README.md#how-the-coach-works' },
      },
    ],
    fixes: [
      {
        text: 'Local hints no longer offer a tractor script as the fix for a harvester job or a plan.',
      },
    ],
  },
  {
    id: 'tractor-harvest-in-practice',
    date: '2027-01-02',
    scripts: [
      {
        text: '`farm.harvest()` no longer works in challenges and coding practice. Replace it with `tractor.attach(Attachment.Harvester)` and harvest each ripe row with the tractor.',
        link: { label: 'Read about practice harvesting', doc: 'README.md#practice-on-a-fresh-field' },
      },
    ],
  },
  {
    id: 'write-your-own-scripts',
    date: '2027-01-02',
    features: [
      {
        text: 'After you supply two buyers, objectives for field work give you the goal and a hint and leave the script to you. Show a solution still reveals a finished script.',
        link: { label: 'Read about writing your own scripts', doc: 'README.md#write-your-own-scripts' },
      },
      {
        text: 'Turn on Ready-made scripts at every step in the farm Settings to get finished scripts back for every objective.',
      },
      {
        text: 'On a new farm, the objective button now runs the starter script that is already in your editor.',
      },
    ],
  },
  {
    id: 'share-script-bundles',
    date: '2027-01-02',
    features: [
      {
        text: 'Share links and downloads now include a script’s role and the machine scripts and helpers it uses. You review every file before adding them, and imported plans stay unscheduled.',
        link: { label: 'Read about sharing scripts', doc: 'README.md#share-scripts-with-their-dependencies' },
      },
    ],
  },
  {
    id: 'coach-fix-open-file',
    date: '2027-01-02',
    fixes: [
      {
        text: 'Choosing Use this script in the Gemini coach now puts the fix into the machine script, plan or saved script you have open. It stays an unsaved draft until you save or discard it.',
        link: { label: 'Read about script files', doc: 'README.md#work-with-multiple-files' },
      },
    ],
  },
  {
    id: 'script-harvesters-and-cancel',
    date: '2027-01-02',
    features: [
      {
        text: 'Scripts can buy harvesters with `farm.buy_harvester(Crop.Carrot)` or `farm.buyHarvester(Crop.Carrot)`. Check first with `farm.has_harvester` and `farm.can_buy_harvester`, or `hasHarvester` and `canBuyHarvester` in TypeScript.',
        link: { label: 'Read about harvesters', doc: 'README.md#plan-a-rotation' },
      },
      {
        text: '`farm.cancel()` ends your active order from a script, including a recurring supermarket order. You keep your stock, just as when you cancel in Contracts.',
        link: { label: 'Read about orders in scripts', doc: 'README.md#automate-the-mornings' },
      },
    ],
  },
  {
    id: 'gemini-coach-reliability',
    date: '2027-01-02',
    features: [
      {
        text: 'You can now ask Gemini for 15 live diagnoses a day, up from 10. When a diagnosis fails, the coach tells you whether Gemini is busy, took too long or needs a short break.',
      },
    ],
  },
  {
    id: 'shared-parking-yard',
    date: '2027-01-02',
    scripts: [
      {
        text: '`tractor.attach(Attachment.Seeder)` no longer fetches a tool on your farm. Drive to the parking spot that holds it, such as `tractor.move(parking.get(4))`, then call `tractor.attach()`.',
        link: { label: 'Read about parking and tools', doc: 'README.md#parking-yard-and-tools' },
      },
      {
        text: 'Tractors on your farm can no longer use `Attachment.Harvester`. Send a harvester with `farm.harvest(Crop.Wheat)` or a harvester script.',
      },
    ],
    features: [
      {
        text: 'A shared parking yard replaces the garage. Tractors start without a tool, and every machine and tool can use any free spot. Leave a tool with `tractor.detach()` or move a harvester with `harvester.park(spot)`.',
      },
      {
        text: 'Click any machine or tool to see what it is. You can also move parked machines from that card or from the Fleet screen.',
      },
    ],
  },
  {
    id: 'cloud-save-recovery',
    date: '2027-01-02',
    fixes: [
      {
        text: 'A dropped connection no longer stops cloud saving with a false warning that the farm changed on another device. The game now retries on its own until the save goes through.',
      },
    ],
  },
  {
    id: 'farm-computer',
    date: '2027-01-02',
    features: [
      {
        text: 'The $600 Farm computer replaces the Script workspace. It lets scripts compare orders with `farm.orders`, read the week’s rain with `weather.forecast()` and check machine fuel and other fields from plans.',
        link: { label: 'Read about the Farm computer', doc: 'README.md#buy-the-farm-computer' },
      },
      {
        text: 'Farms that bought the Script workspace now own the Farm computer, and `Gear.Workspace` still works. A new season starts without it, so check `farm.has_computer` or `farm.hasComputer` first.',
      },
      {
        text: 'Every player can now keep saved global scripts open in their own tabs without losing unsaved edits.',
      },
    ],
  },
  {
    id: 'unlimited-farm-saves',
    date: '2027-01-02',
    features: [
      {
        text: 'Keep as many farms as you like. Cloud saves share 20 MB per account, and Load Game lists your most recent farm first.',
        link: { label: 'Read about saving farms', doc: 'README.md#main-menu' },
      },
    ],
  },
  {
    id: 'launch',
    date: '2027-01-02',
    summary:
      'AcreOS launched for the Gemini New Year Virtual Hackathon. This is what the game included at launch.',
    features: [
      {
        text: 'Drive tractors and harvesters with Python or TypeScript. Every new farm starts with a skippable tutorial and an order for six crates of wheat.',
        link: { label: 'Play AcreOS', to: '/' },
      },
      {
        text: 'Grow 20 crops, run five processing plants and supply 19 buyers across three farms. After the last buyer, start a new season with harder rules.',
      },
      {
        text: 'Give each machine its own scripts, combine them in field plans and schedule them to run every morning.',
        link: { label: 'Read about machine scripts and plans', doc: 'docs/fleet-plans.md' },
      },
      {
        text: 'Choose from three tractor models and 14 harvesters, each built for its own crops.',
        link: { label: 'Open the model gallery', to: '/models' },
      },
      {
        text: 'Preview a script before it spends anything. Use `farm.wait()` to skip days from code, and inspect variables with breakpoints, a call stack and watches.',
        link: { label: 'Read the debugging guide', doc: 'README.md#debug-a-script' },
      },
      {
        text: 'Find out why a harvest script skipped three rows in a guided Gemini example.',
        link: { label: 'Debug with Gemini', to: '/debug' },
      },
      {
        text: 'Learn with 12 coding exercises on fields that reset after every run.',
        link: { label: 'Open coding practice', to: '/practice' },
      },
      {
        text: 'Earn medals in six fixed challenges and a daily challenge that is the same for everyone.',
        link: { label: 'Open challenges', to: '/challenges' },
      },
      {
        text: 'Watch three tractors finish a supermarket order on a farm that needs no save slot.',
        link: { label: 'Try the automation demo', to: '/demo' },
      },
      {
        text: 'Share a farm seed to play the same land as a friend, prepare for frost, gales and rush orders, and collect 36 achievements.',
      },
    ],
  },
]
