# <img src="apps/landing/public/acreos.svg" alt="AcreOS" width="270" height="84">

Built for the [Gemini New Year Virtual Hackathon](https://cerebralvalley.ai/e/gemini-new-year-hackathon), hosted by [Google DeepMind](https://deepmind.google/) and [Cerebral Valley](https://cerebralvalley.ai/). [See the development history](#hackathon-development-history).

AcreOS is a 3D farm simulation that you run with Python or TypeScript. You write the code that drives tractors and harvesters, and Gemini helps you debug it. AcreOS is built for adults, including career changers, developers and hobbyists, who want to practice programming and automation.

The [adaptive course](#learn-with-an-adaptive-course) teaches six programming concepts to adults moving into software. Gemini designs each follow-up exercise around the learner's last mistake, and the simulator checks that exercise before the learner sees it.

It's easy to get stuck on a bug that raises no error. The program finishes, does the wrong thing and leaves you no message to look up. In AcreOS you can see that kind of mistake in the field. A loop that skips every other row runs cleanly and leaves half the wheat standing.

Ask the Gemini coach for a diagnosis on your farm, in coding practice or in the debug demo. Gemini reads your script alongside a report from the simulation, with the state of each row, the tractor, the weather and your stock. It marks the affected rows and the line responsible, then asks you to predict what the code does before it explains.

Gemini also suggests a small fix. AcreOS runs that fix on a copy of your field first and shows you the result. If the fix fails that test, Gemini gets one more try. You decide whether to use it, and it only runs on your farm when you start it yourself. [Debug the harvest](#debug-the-harvest-with-gemini) to see how one line changes the field.

In the campaign you start with six rows of bare soil and a wheat order from the local bakery. Grow 20 crops, run five processing plants and coordinate a fleet across seven fields on three farms. Supply 19 buyers, up to the national retailers with their 320-crate order.

[Start the course](https://play.acreos.hivedale.com/learn) · [Play AcreOS](https://play.acreos.hivedale.com/) · [Coding practice](https://play.acreos.hivedale.com/practice) · [Challenges](https://play.acreos.hivedale.com/challenges) · [Try the automation demo](https://play.acreos.hivedale.com/demo) · [Run locally](#run-locally) · [Google sign-in](#google-sign-in-and-cloud-saves) · [First delivery](#first-delivery) · [Events](#farm-events) · [Scripting](#choose-a-language) · [Machine scripts and plans](#program-a-fleet) · [Preview a script](#preview-a-script) · [Production](#plan-production) · [Crops](#plan-a-rotation) · [Farms](#manage-three-farms) · [Automation](#automate-the-mornings) · [Debugging](#debug-a-script) · [Development](#implementation-and-checks)

![A Python script harvesting row 4 on North Field, with three of the six wheat crates already in storage](docs/screenshots/harvest.webp)

## Hackathon development history

I built AcreOS from scratch during the hackathon. The build window opened on December 31, 2026 at 17:00 UTC. [GitHub records the repository’s creation](https://api.github.com/repos/mkccl/AcreOS) at 21:55 UTC that day, just under five hours later.

The [first commit](https://github.com/mkccl/AcreOS/commit/2397ee44c32a71b7a9054bd8598c2025b6a49514) set up TanStack Start and shadcn/ui. The home page displayed only “AcreOS”. The first two pull requests added the [start menu and three save slots](https://github.com/mkccl/AcreOS/pull/1) and the [first playable 3D farm controlled with Python](https://github.com/mkccl/AcreOS/pull/2). The [commit history](https://github.com/mkccl/AcreOS/commits/main/) tracks the game’s development from there.

## Learn with an adaptive course

Choose **Learn to code** on the main menu or open [the course](https://play.acreos.hivedale.com/learn). It needs no account or save slot. Pick Python or TypeScript and start with loops, or jump to any concept.

| Concept | First task | Twist |
| --- | --- | --- |
| Loops | Cultivate every row. | Cultivate every other row. |
| Conditions | Water only the dry rows. | Water only the dry rows of one crop. |
| Counters | Plant an exact number of rows. | Plant the last rows that qualify. |
| Filters | Plant only on one soil type. | Also skip rows that are already planted. |
| Sorting | Harvest the largest yields. | Harvest the smallest yields. |
| While loops | Work while time allows and park by 18:00. | Skip rows that are already tilled. |

Each exercise is one run on one field. The tractor is already there with the right tool.

**Hidden fields.** When your script solves the field, the same script runs on two or three hidden fields with the same goal and a different layout. A script that names fixed rows or repeats a fixed number of passes passes the first field and fails there. The course calls that a shortcut. You can improve the script or practice the idea on a new field.

**Help in steps.** **Ask for a nudge** gives you a question. **Show a hint** points at what to change. **Show the solution** is the last resort and asks you to confirm. The simulator tests every solution before you see it. The course records the highest step you used.

**The next exercise.** Solving an exercise without help masters its concept and moves you on. After help, a shortcut or a skip, you get a follow-up on the same concept. Gemini reads your script and up to three failed attempts, names the gap and proposes two fields, each with a reference solution. The [verification](apps/game/src/game/learn/adapt.ts) in your browser accepts a proposal only when:

1. The settings are valid for one of the [twelve exercise templates](apps/game/src/game/learn/templates.ts) and the concept is one the course allows next.
2. The reference solution passes the new field and all of its hidden fields.
3. Your previous script fails on the new field.

If both proposals fail, Gemini gets the reasons and one more try. After that, or when Gemini is off, busy or out of requests, a built-in designer chooses the field and runs the same checks. The card says **Designed by Gemini** or **Built-in exercise** and lists what the simulator checked. If your script already solves every field the designer can find, the card says so. After three follow-ups in a row without an independent solve, the course moves to another concept and comes back later.

**Progress.** **Progress** shows how many follow-ups you solved without help, along with your history per concept. **Download report** saves an anonymous JSON summary without your code. Progress stays in this browser.

**Two sample learners.** [The comparison](https://play.acreos.hivedale.com/learn?demo=compare) shows two invented learners who finished the same watering exercise. One hard-coded the dry rows and the other needed the solution. Choose whether to use Gemini, then **Design both follow-ups** to see what each gets next. Nothing there changes your progress.

### Gemini in the course

The course uses the same [Gemini setup](#optional-gemini-setup). Nothing is sent until you tick **I am at least 18 years old.** and choose **Use Gemini**. You can also continue without Gemini. Requests go to `/api/learn` and carry your script, recent attempts and results. The [server](apps/game/src/server/learn.server.ts) rebuilds the exercise from its settings and asks for structured JSON through the [course prompts](apps/game/src/game/learn/tutor.server.ts). Help uses low thinking unless `GEMINI_THINKING_LEVEL` is set.

The course has its own daily budget: 20 requests per guest, 200 for all guests together and 40 per account, with three seconds between requests. Change them with `ACREOS_LEARN_GUEST_DAILY_LIMIT`, `ACREOS_LEARN_GUESTS_DAILY_LIMIT` and `ACREOS_LEARN_ACCOUNT_DAILY_LIMIT`. These requests count toward the site limit of 300 and leave the `/debug` guest allowance alone. A second attempt counts only toward the shared limits. `ACREOS_GEMINI_GUESTS_ENABLED=false` turns off guest access here too.

To measure live quality, run `GEMINI_API_KEY=... node apps/game/benchmarks/learn-bench.mjs --json learn-bench.json`. It sends prepared learner cases through the real course logic and reports how often Gemini's answers pass verification, how long they take and how many tokens they use. Add `--limit 4` for a short run.

## Debug the harvest with Gemini

Choose **Debug with Gemini** on the main menu or open [the debug demo](https://play.acreos.hivedale.com/debug). No save slot or sign-in is needed.

1. Choose **Run script**. The combine picks up three of the six wheat crates. Watch it return to its parking spot.
2. Choose **Diagnose with Gemini** for a live diagnosis, or **See Gemini example** in the console for a saved one. When live Gemini is off, **See Gemini example** is the main button. The coach opens in the center of the screen with the line to inspect and a question. Choose an answer for an explanation. **View rows 2, 4, 6** takes you back to the field, and **Resume lesson** reopens the coach with your answer intact.
3. Edit the loop yourself or choose **Review fix** and **Use this script**. Choose **Restore previous script** in the console to undo it before finishing. The coach has already tested the fix in the simulator and shows the result, such as 3 of 6 crates → 6 of 6. Choose **Run script** again. The combine finishes the three remaining rows on the same field.
4. Switch to **TypeScript** for a fresh field and a different bug, or pick **Short rows** or **Stuck on row 1** under the goal bar to test live Gemini on two other silent harvest bugs. Switching languages keeps both drafts. Switching scenarios or restarting clears them.

![The saved Gemini example connects three unfinished wheat rows to the slice on line 4](apps/landing/public/debug-harvest.webp)

### How the coach works

The coach works in the [debug demo](#debug-the-harvest-with-gemini), on your own farms, in the [automation demo](#try-the-automation-demo) and in [coding practice](#get-help-from-the-coach-in-practice). Challenges have no coach. On a farm, the tutorial introduces it. Open **Gemini coach** above the console, or choose **Diagnose with Gemini** in the console after a failed run.

Opening the coach sends nothing to Gemini. The first time, you see a **Local hint** based on the game rules, or in practice the exercise's own feedback and hints. In the debug demo it opens the saved example when one fits. Local hints work without an account or an API key. Only **Diagnose with Gemini** starts a live diagnosis.

On a [configured installation](#optional-gemini-setup), the [server](apps/game/src/server/coach.server.ts) checks your Google sign-in or [guest access](#guest-diagnoses-in-the-demo), your age confirmation and the request limits. If you ask for a diagnosis before signing in or confirming, it starts as soon as you finish. The server then calls the Gemini API, by default `gemini-4-hydrogen`. The API key stays on the server.

What Gemini receives depends on where you ask:

| Where | What Gemini reads |
| --- | --- |
| Debug demo | Your script and a report on the six rows and the last run. For guests, the server builds that report itself. Signed-in players also send a JPEG of the field when WebGL is available. |
| Farm and automation demo | Your script, its role, the saved scripts it calls, your machines, a farm report with the last run, recent logs and errors, and a JPEG of the field when WebGL is available. |
| Coding practice | Your script and the result of your last attempt. The server adds the exercise's goal, constraints, hints and starting field. Practice sends no image. |

The [instructions](apps/game/src/game/coachPrompt.ts) list the game commands for your language and tell Gemini to treat the report as ground truth. On a farm, the [coach context](apps/game/src/game/coachFiles.ts) adds the script's role, so a global script, tractor job, harvester job, field plan or farm plan gets the commands, rules and an example for that role. Commands that need the Farm computer appear only when you own one. The context also holds the machine roster and the saved source of up to eight jobs, plans and helpers the script calls.

The [Gemini API adapter](apps/game/src/game/gemini.server.ts) asks for structured JSON. The answer has a short observation, the affected rows, a source line, a prediction question with two choices, an explanation and a replacement script. Gemini is asked to change as little as possible. The server rejects an answer whose row or line numbers fall outside what was submitted.

The coach labels the answer **Live Gemini**. While you wait, it lists what it sent and shows each step of the check. Expand **What Gemini inspected** on the answer to see the script role, row count, called files, whether a field image was included, and the simulator test status. **View rows** closes the dialog so you can inspect the affected rows. Their outlines follow the camera and also appear in the fallback table. Editing the script clears the highlights and prevents applying a stale fix.

**Review fix** shows the suggested change, and **Use this script** puts it in the editor. In a saved file the fix is saved right away, and **Restore previous script** in the console undoes it. When the fault is in a called script, the coach names that file and opens it with the fix. The game never runs a suggestion on your farm automatically.

The debug demo includes two [saved Gemini Hydrogen responses](apps/game/src/game/coachDemo.ts), one per language. The Python diagnosis used a field image, the script and a structured report. The TypeScript diagnosis used the script and report. Each replay is labelled **Saved Gemini example** and appears only for its matching starter and field result. Replaying a response makes no model call. If you cancel a live diagnosis there, reach a limit or get no answer, the coach shows the saved example or a local hint.

Local hints for harvester jobs and plans explain the problem without offering a replacement script.

#### Tested fixes

Before the coach offers a fix from Gemini, live or saved, the [fix check](apps/game/src/game/fixCheck.ts) runs it in a background worker on a copy of your farm. The test uses the same language, field, role, machine, saved scripts and rules for tools and harvesting as your next run. A fix for a called script is tested by running the caller with that script replaced. Nothing from the test reaches your farm. Local hints are not tested.

In the debug demo, a fix has to finish the harvest, and the coach shows the crates before and after. In practice, the exercise's own check decides. On a farm, a fix only has to run. The coach then reports rows worked, crates harvested, cash and errors. It puts your own script beside the fix when both can start from the same farm. If your script already ran and changed the farm, the coach shows only the fix. It also warns when a fix adds purchases, sales, contract changes, deliveries or time advances that your script did not contain.

When a live fix fails to run or misses the goal of the debug demo or a practice exercise, the coach sends the failure to Gemini once and tests the second attempt. If that fails too, the coach says so and does not offer the fix. You can stop a test at any time, and an untested fix stays hidden. Editing the script or changing the farm discards the result. After a change to the farm, **Test again** checks the fix once more.

A mode with a goal passes a `FixGoal` to the check. Coding practice sets `start`, so every test begins on the exercise's original field under practice rules, and `check` is the exercise's own check. `needs` lists the commands an exercise requires, which raise no warning when a fix adds them.

## Practice on a fresh field

Choose **Coding practice** in the main menu or open [Coding practice](https://play.acreos.hivedale.com/practice). Pick Python or TypeScript, run the starter and check the field. Twelve progressive exercises build from single-row loops up to multi-field coordination, and each starter leaves a job unfinished.

| # | Exercise | What to change |
| ---: | --- | --- |
| 1 | Loops | Make the tractor cultivate all five sections of row 1 in one run. |
| 2 | Conditions | Water the dry corn and leave the healthy rows alone. Click the goal to see moisture readings on the field map. |
| 3 | Variables | Track how many tilled rows you plant so you sow exactly 3 carrot rows and leave 1 tilled row open. |
| 4 | Functions | Add a crop parameter to your row helper to cultivate bare rows, switch to the seeder and plant carrots across all 6 rows. |
| 5 | Lists | Filter `field.rows` to tilled loam rows and plant soybeans only on them. |
| 6 | Sorting | Sort ripe rows by `row.crates` so three passes before 18:00 harvest 12 crates. |
| 7 | While loops | Cultivate as many rows as fit while keeping shift time to park in the garage before 18:00. |
| 8 | Harvest | Pack the bistro order and deliver by 18:00. You have time for three wide passes. |
| 9 | Urgency | Prioritize rows with the earliest `row.pick_by` across two days so lettuce never spoils overnight. |
| 10 | Deadlines | Plan a second carrot wave on the `sow_by` cutoff day to deliver the grocer order by day 5. |
| 11 | Field care | Check `weather.rain_expected` so tonight’s rain covers dry rows and your shift goes to weeding and fertilizing. |
| 12 | Two fields | Use `farm.shortage()` so North Field plants carrots while East Field’s scheduled harvester covers wheat for the bistro order. |

Each run starts on the original field. Use the header picker (or previous/next buttons) to browse exercises in order and see your progress. **Preview** lets you inspect the plan and **Hints** offers two clues. Finish the run to check your solution. You can try the exercises in any order and keep a separate draft for each language. Solved exercises are remembered in your browser without using any farm save slot. Use **Download script** in the editor to keep a copy of a draft before leaving or reloading.

Practice and challenges harvest differently from your own farm. The tractor collects crops with `Attachment.Harvester`, and `farm.harvest()` is turned off. If the tractor holds another tool, call `tractor.park()` and `tractor.attach(Attachment.Harvester)`, then drive over each ripe row and call `tractor.work()`.

### Get help from the coach in practice

Choose **Gemini coach** above the console, or **Diagnose with Gemini** in the console after an attempt that fell short. The first three exercises share [guest access](#guest-diagnoses-in-the-demo) with the debug demo, so you can try live diagnoses there without signing in. Later exercises use the same Google sign-in, 18+ confirmation and daily limits as your farm. Challenges have no coach.

Without Gemini, the coach shows the feedback from your last attempt and the exercise's two hints. It offers no replacement script.

For a live diagnosis, the browser sends your script, the exercise ID and the result of your last attempt, including its feedback, errors, printed output and the rows it left. The [server](apps/game/src/game/practice/coachGuide.ts) adds the goal, the [constraints and concept](apps/game/src/game/practice/coachNotes.ts) of the exercise, its hints, the starting field and any partner script. Practice sends no field image. Gemini is asked for the smallest change that solves the whole exercise from the original field and keeps the concept it teaches. It follows the practice rules for tractor harvesting and may add `farm.sleep()` or `farm.deliver()` when the exercise needs them.

The coach [tests the fix](#tested-fixes) against the exercise's goal and shows your progress before and after, such as 1/5 sections cultivated → 5/5. A fix that misses the goal goes back to Gemini once. **Use this script** replaces only the draft for this exercise and language. Choose **Restore previous script** in the console to get your draft back before you solve the exercise.

## Earn medals in challenges

Choose **Challenges** in the main menu or open [Challenges](https://play.acreos.hivedale.com/challenges). Each of the six challenges starts from its own fixed farm, and every run starts fresh.

| Challenge | Job | Scored on |
| --- | --- | --- |
| First furrows | Cultivate six rows on day 1. | Shift minutes, fuel, code size |
| Dry spell | Leave no corn row dry tonight. | Shift minutes, fuel, code size |
| Same-day turnaround | Store six rows of wheat and sow them again on day 1. | Shift minutes, fuel, code size |
| Corn against the clock | Store six crates of corn. | Game days, fuel, code size |
| Read the soil | Store 12 crates of oats. | Game days, fuel, code size |
| Three-crop relay | Store six crates each of wheat, carrots and corn. | Game days, fuel, code size |

**Daily challenge** at the top of the page is new every day at midnight UTC. Everyone gets the same farm, job and medal limits for that date. The jobs take turns: a watering round, a quick turnaround, a soil survey and a mixed order, with different crops, rows and amounts each time. Each day keeps its own personal best. To race a friend, open the challenge and send them the page address. It still opens that day's challenge later. No account or server is involved.

Open **Medals** below the editor to see the limits for bronze, silver and gold. A medal needs every limit in its column. Code size counts each word, number and symbol, including text in quotes, and a very long word counts once per 20 characters. Comments, spacing and descriptive names are free. Python and TypeScript have their own code limits. Buying equipment ends the run without a score. As in [practice](#practice-on-a-fresh-field), the tractor harvests with `Attachment.Harvester` and `farm.harvest()` is turned off.

Your browser keeps a personal best and its script for each challenge and language. A better medal always wins. With the same medal, time decides first, then fuel, then code size. After each scored run you see the change against your best. Use the restore button in the editor to load your best script again. Challenges use no save slots and never change a farm.

To share a challenge attempt, use **Copy link** or **Copy result** in **Medals** (or the link button in the editor toolbar). The link opens that specific challenge with the script stored in `#`, and **Copy result** copies a short medal and score summary. Opening a challenge link shows the code for review first without running it, and recomputes the medal and score only when you run the script—any score placed in a URL is ignored.

## Try the automation demo

Open [Clover Steps on day 39](https://play.acreos.hivedale.com/demo) or choose **How to Play → Try automation demo**. This mid-game farm has eight buyers supplied and one morning left to fill an order from the Growers’ co-op for six crates each of soybeans and sunflowers. Three soybean crates and two sunflower crates are in storage. The rest ripen overnight on North Field. East Field grows tomatoes and rice, South Field grows grapes and cotton, and an oil press and a textile mill process the harvest.

Choose **Preview delivery**, review the plan and select **Run all**. A [farm plan](docs/fleet-plans.md) runs one field plan per field. Each field plan sends the matching harvesters and then gives the tractors their jobs. On North Field a second tractor sows behind the one that tills. Switch fields to watch them work at the same time. Afterwards the farm plan delivers the order, sells finished goods, starts new batches and ships more crops to the plants. Open **Run report** to see how the Python and TypeScript scripts worked together, or choose a plan or machine above the editor to read its code.

The co-op pays $2,100 and sales bring in $4,550. After $320 in overnight upkeep, $820 for seed and $325 for processing and freight, you have $23,645. This completes the demo with nine buyers supplied. Ten more buyers remain in the full campaign. The plans keep running if you advance further. **Settings → Restart demo** puts you back on day 39.

The demo runs in memory. You can edit and test its scripts without changing any saved farm. Reloading or leaving resets the demo.

## Run locally

This pnpm workspace contains two independently buildable apps. Use Node.js 24 and pnpm 10 from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

| App | Local URL | Start one app | Build one app |
| --- | --- | --- | --- |
| [Game](apps/game) | [localhost:3100](http://localhost:3100) | `pnpm dev:game` | `pnpm build:game` |
| [Landing page](apps/landing) | [localhost:3101](http://localhost:3101) | `pnpm dev:landing` | `pnpm build:landing` |

`pnpm dev` starts both apps. The game uses WebGL 2. Both languages and local debugging hints work without an API key. The browser stores your guest [saves and settings](#main-menu) per origin, including the port. If you have saves on port 3000, run `pnpm --filter @acreos/game exec vite --port 3000 --strictPort` to access them and download a backup before moving. If 3D playback is slow, see [graphics settings](#graphics-settings).

### Google sign-in and cloud saves

AcreOS works without Google credentials. To enable **Sign in with Google** on the main menu, use Node.js 24 and a persistent SQLite file on the server.

1. Follow [Google’s web setup guide](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) to configure the consent screen and create a **Web application** OAuth client. Under **Authorized JavaScript origins**, add `http://localhost`, `http://localhost:3100` and the public HTTPS origin for each deployment you use. Add test users if the Google project is in testing.
2. Copy [`.env.example`](apps/game/.env.example) to `apps/game/.env.local`, set `GOOGLE_CLIENT_ID` to the web client ID and restart the dev server. The Google button uses a popup and JavaScript callback. It needs no client secret, redirect URI, Gemini key or Drive permissions.
3. For a hosted build, set `GOOGLE_CLIENT_ID`, `ACREOS_ORIGIN` (for example `https://play.acreos.hivedale.com`) and `ACREOS_DB_PATH` in the server process. Use a private writable directory outside the web root on a persistent volume. The default database is `~/.local/share/acreos/farms.sqlite`. AcreOS creates the tables on first use. All requests must reach the same database. Separate ephemeral instances will lose or split sessions and saves.
4. Sign in, create a farm and choose **Settings → Manage save & exit**. In a separate browser sign in with the same account and check **Continue**. Sign out from **Cloud saves** to return to the original browser slots.

The server [verifies Google ID tokens](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) and keys farms by the verified Google subject and slot. It refuses writes that would take one account past 20 MB. The database holds each farm, including its scripts and drafts. Sessions last 30 days and use an HTTP-only cookie. AcreOS stores the verified email for account display and optional developer access during the session and discards the Google credential after verification. Sign-out revokes the current session and keeps the farms.

### Developer tools

Set `ACREOS_DEV_EMAIL` to one Google email in `apps/game/.env.local` or the hosted server environment, then restart the server. Leave it blank to disable developer tools. The server checks the signed-in account’s verified email on every developer action.

Sign in with that account, open a cloud farm and go to **Settings → Developer tools** while the tractor is idle. **Changes save immediately to the current slot.** Keep a separate slot for a regular playthrough.

Use **Save checkpoint** before experimenting. Each cloud slot has one checkpoint, including the field selection, scripts, drafts, schedules and developer settings. **Restore day …** replaces the current save with that snapshot. Deleting the slot also deletes its checkpoint. Download a backup first if you need a separate copy.

| Section | What you can test |
| --- | --- |
| Farm | Reset the current season to day one, unlock equipment or buyers, expand fields to 12 rows, ripen crops or clear fields. Toggle the selected field’s engine, sensor and greenhouse. Buyer unlocks add the required farms, storage, plants and delivery milestones, leaving the season trophy to earn. |
| Time | Advance 1, 7 or 30 days, jump to the next start of a season, or apply rain, frost or a gale for one night. These jumps process normal overnight changes and skip scheduled scripts. Use the regular next-day controls to run schedules. |
| Resources | Add $50,000, set a whole-dollar balance, fill unused home storage with a crop or finish queued production. Refill the selected tractor and restart the shift, or freeze the whole fleet’s fuel or clock during runs. |
| Presets | Start fresh, try two fields in early game, run five plants in mid game, explore all three farms in late game or stress-test seven scheduled tractors on 84 rows. |

Reset and presets keep your scripts and drafts, unlink machinery and disable schedules. Presets start a new season history on the same seed. **Stress test** adds a harvest routine. Advance one day with the regular controls to watch the fleet work.

### Deployment

Install once from the workspace root with `pnpm install --frozen-lockfile`. Use the same lockfile for both apps.

- **Game** — Run `pnpm build:game` and deploy the TanStack Start server and client from `apps/game/dist`. Keep the game on its existing origin so browser saves and shared links continue to work. Move any existing game `.env.local` into `apps/game`. The **Changelog** link defaults to `https://acreos.hivedale.com` in production and `http://localhost:3101` in development. To change it, set `VITE_LANDING_URL` to the landing origin before starting Vite or building the game. Canonical links and link previews use `https://play.acreos.hivedale.com`. To change that, set `VITE_GAME_URL` to the game origin before building the game.
- **Landing page** — Run `pnpm build:landing` and publish `apps/landing/dist` at the root of a static site. The trailer and field example are included. Game links default to `https://play.acreos.hivedale.com` in production and `http://localhost:3100` in development. To change the destination, set `VITE_GAME_URL` to the game origin before starting Vite or building the page. The landing site needs no game server or keys to render.
- **Changelog** — The landing build writes `changelog.html`. Configure the static host to serve it at `/changelog`. Both builds read `apps/landing/src/changelog/entries.ts`, so build from the full repository and deploy both apps together after changing it.

`pnpm preview` serves both built apps on ports 4173 (game) and 4174 (landing). For a fully local preview, build with `VITE_GAME_URL=http://localhost:4173 VITE_LANDING_URL=http://localhost:4174 pnpm build`.

After a deploy, run `pnpm check:live`. It requests the game links in this README and confirms that the canonical link, `og:url` and `og:image` of each public page and one achievement page load from the game origin. Add `--require-gemini` to verify that `/api/coach?scenario=debug` reports active live guest diagnoses, and `--landing` to check `/` and `/changelog` on the landing site. For a game built with `VITE_GAME_URL`, pass the same origin, for example `pnpm check:live http://localhost:4173`.

## First delivery

Choose **New Game**. If you’re signed out, sign in with Google for cloud saves when available or choose **Play offline** to save in this browser. Name your farm and select **Start Game**. You can keep the suggested [farm seed](#farm-seeds).

You start on your farm with an eight-step tutorial. The camera visits your tractor and your harvester. The cards then explain how scripts run, how a global script calls machine jobs and how to [copy a job’s ID or run call](#work-with-multiple-files). That step opens a job to point at its ID and returns to your previous file when you move on. The last cards point out the **Gemini coach**, the **Next day** button and the shop. Everything on the farm works as usual in the meantime. Running the first script counts as its step.

Choose **Skip tutorial** or press Escape to leave it at any point. To see it again, open **Guide → Replay farm tutorial**.

The local bakery has already ordered six crates of wheat for $800, due by the end of day 3.

1. Select **Run script** in the editor or **Run · Cultivate the field** under the order. Your only tractor, the A84, picks up the cultivator in the [parking yard](#parking-yard-and-tools), cultivates all six rows on North Field and puts the cultivator back.
2. Select **Load next script** in the console, then run it. The tractor fetches the seeder from its parking spot and drives back out. Planting costs $25 per row. The balance falls from $1,250 to $1,100.
3. Load and run the next script, `farm.sleep()`. Your wheat ripens overnight and the script resumes on day 2. You can also choose **Next day** above the field.
4. Load and run the harvest script. You now have six crates in **Storage**. Choose **Deliver to Local bakery** to collect $800. Your balance is $1,900.
5. Buy the **Carrot top-lifter** for $600 in **Shop → Harvesters**. Then choose the village grocer in **Contracts**. The grocer wants ten carrots in five days. With six rows, you’ll need two harvests. Plant the first batch today.

After your first delivery, try passing a number of days. For carrots, **Sleep and harvest** calls `farm.sleep(2)` and then harvests in the same run. You can skip 1 to 30 days at a time. **Guide → Skip days from code** explains the command and loads **Automate three seasons**, which repeats a full cycle. Existing scripts using `farm.wait()` or `farm.wait(n)` work unchanged.

The folder button opens example scripts. Search the **API** tab by name or description, filter by function, property or enum, and copy a command without replacing your draft. The **Guide** explains the farm controls. Ctrl or ⌘ + Enter runs or pauses a script.

**Run script** keeps the editor and console visible so you can follow the highlighted line. Pause and choose **Step** to advance one tractor action at a time. During playback, choose **Open field** to fold the editor down to the current instruction. Choose **Show script** or press Escape to bring it back. A breakpoint brings the debugger back automatically.

The camera starts free and keeps your chosen view through script runs. Drag to pan, right-drag to orbit and scroll to zoom. Click or tap a tractor or harvester to follow it. Outside playback this also opens a linked job, if available. Click it again, pan, or select **Release camera** to stop following. **Field overview** fits the whole farm in view.

### Write your own scripts

Ready-made scripts guide you through your first two buyers. After the second delivery, an objective that needs field work states the goal and names one or two commands that help, such as `tractor.move(parking.get(4))` for the spot that holds your seeder and `tractor.plant(row, Crop.Carrot)`. The same hint appears in the console, in **Fields & tractors** and in local hints. Later [seasons](#start-a-new-season) start this way.

**Write the script** moves you to the editor. If the open job or plan can't run those commands, it opens your global script. **Show a solution** displays a finished script that you can load. Delivering, opening the shop or contracts, switching fields and waiting for the next day still take one click. Click the objective's title to fold the hint away.

To get finished scripts back, turn on **Settings → Ready-made scripts at every step** inside a farm. Your browser remembers the choice. The [automation demo](#try-the-automation-demo) always offers ready-made scripts.

## Farm seeds

Every new farm grows from a seed. It sets which nights it rains, the soil in each row, how each price rises and falls, how much most buyers order and pay, and when [events](#farm-events) strike. Keep the suggested seed, choose **New seed**, or enter your own with up to 16 letters, numbers or hyphens. Capitals don't matter.

The same seed gives the same farm in every browser. To race a friend, send them your seed. You can copy it in **New Game**, from the farm in **Load Game**, or in **Settings** while you play. Reloading, previewing or resetting the farm never changes its seed, and the rain forecast always comes true. The price outlook only changes when you sell.

Every farm has an easy start. The bakery order is always the same, and the first four buyers never ask for more or pay less than on a farm without a seed. Farms started before seeds, the demo and the practice exercises have no seed and keep their original weather, soil, prices and orders.

## Farm events

New farms can have events. They start once you have supplied three buyers, and there are about two per season. Each one needs a different response:

| Event | Notice | What happens | How to prepare |
| --- | --- | --- | --- |
| Frost | 3 days | Growing rows below 70 moisture fall two days behind. Never in summer or on a rainy night. | Water growing rows that day. Irrigation and greenhouses also protect them. Sow after the frost, because fresh rows start at 60. |
| Gale | 3 days | Ripe rows are destroyed, even in a greenhouse. Tractors left in the field start the next shift at 09:00. | Harvest every ripe row, then call `tractor.park()`. |
| Rush order | 5 days | A buyer pays twice the usual price for one crop. It runs beside your contract and does not count as a new buyer. | Plant the crop early and keep the crates until you have them all. Missing it costs nothing. |

The field view, **Crops** and **Contracts** show each event as soon as it is announced. On a frost day, the rows that would freeze turn white until you water them. On a gale day, the crops bend. Scripts read the same notices:

```python
for event in farm.events:
    print(event.kind, event.day, event.days_left)

if farm.event_tonight(FarmEvent.Gale) and farm.minutes_left >= tractor.travel_minutes:
    tractor.park()
```

TypeScript uses `event.daysLeft` and `farm.eventTonight(FarmEvent.Gale)`. Check `row.frost_safe` before a frost. For a rush order, read `event.crop`, `event.crates`, `event.reward` and `event.sow_by`, then call `farm.deliver_rush()` when `farm.can_deliver_rush` is true. Load **Example scripts → Prepare for events** for a daily routine that handles all three. Run reports list what each event did overnight.

Events come from the farm seed, so reloading, previewing or skipping days never changes them. Clear **Farm events** in **New Game** to play without them. Farms from before events keep playing without them until you choose **Settings → Turn on farm events**, which can't be undone. The demo, practice and challenges have no events.

## Choose a language

Use the file picker or the language selector to switch between **Python** (farm.py) and **TypeScript** (farm.ts). Each farm keeps a separate draft and previous script for each language. Switching opens the other draft, starting with the current task on first use, or with its hint once you [write your own scripts](#write-your-own-scripts). Existing saves open in Python. Examples, completions, the API tab and hints follow the selection.

When the farm and editor sit side by side, drag the divider left for more coding space or right for a wider farm. You can also focus the divider with Tab and use the left and right arrow keys. Your browser remembers the width across farms, practice and challenges. Double-click the divider or press Enter while it has focus to restore the default.

Click an underlined script ID to open that job in a tab. Select the caller’s tab to return to the same place in your code. The current global draft stays on the left. Switch between Python and TypeScript drafts in the file picker.

Monaco opens by default on desktop. Narrow screens (850 px and below) and devices with a coarse primary pointer start in CodeMirror. Use the workspace button to switch editors with the same draft. Resizing keeps your current editor open.

In Monaco, press **F1** for commands, **F12** for a definition, **Shift + F12** for references and **F2** to rename a local symbol. Hover for documentation and types, or type an opening parenthesis for parameter hints. **Editor settings** in the toolbar saves font size, wrapping, minimap, sticky scroll, parameter hints and game shortcuts in this browser.

Pyright and the TypeScript language service check the active script locally with typed farm APIs. These checks complement the game’s parser and are advisory. A script can still fail at runtime, for example when a field lacks the required equipment. Saved helpers contribute bindings to their callers. Edit a helper in its own tab and update callers separately when renaming a shared function.

To edit a long routine, use the magnifying glass or press Ctrl or ⌘ + F inside the editor. Enter and Shift + Enter move between matches. Replace one or all matches, then press Escape to return to the code. Ctrl or ⌘ + Z undoes the replacement. During manual playback you can still search the locked draft.

The global starter lists your vehicles with `machines.all` and runs the tractor’s **Whole field** job by its short ID. Click the tractor to open **Whole field**. This job visits every row in `field.rows` and loops over `tractor.route` to cultivate it. Each step moves 8 m and works one section. You can also write the steps yourself. Pair each horizontal move with a work call to use the tool as the tractor moves. Leave out the work call to skip that section. You can run the starter again. `tractor.can_work()` skips rows that are already cultivated, so the tractor finishes only the bare ones.

```python
tractor.move(parking.get(3))
tractor.attach()
tractor.drive_to_field()
tractor.move(Direction.Right)
tractor.work()
tractor.move(Direction.Right)
tractor.work()
```

With **Wide implements** equipped on a compatible tractor, `tractor.work()` automatically unfolds the cultivator, seeder (including the direct drill) or sprayer to cover the current row and the row below. It stays narrow on the last row or when the rows can’t be worked together. The seeder charges for each new row and stays narrow if you can only afford one. Use `tractor.work(tractor.row)` to work just the current row.

The two moves cover 16 m. A 40 m row has five sections. The stage changes when you finish all five. Read `tractor.position.column` for the grid line from 0 to 5, and `tractor.row.completed` for the number of sections worked in the current stage. The seeder charges once when planting begins. Growth and harvest rewards start only when the row is complete.

Select **Grid** below the camera controls to see each 8 m section as a tile. Rows start at **R1** on the north side. Columns start at **C1** by the entrance. For example, **R2 C3** is the 16–24 m section of `field.rows[1]`. The tractor stops on the lines between tiles.

Read `tractor.position` and `field.size` in either language. Each is a snapshot, so read it again after moving or expanding the field.

```python
# After the two moves above on the starting field
pos = tractor.position
print(pos)                               # R1 C2
print(pos.row, pos.column, pos.tile)     # 0 2 R1 C2
size = field.size
print(size.rows, size.columns, size.tiles)    # 6 5 30
```

`pos.row` is the index in `field.rows`, starting at 0. `pos.column` is the grid line where the tool stopped. `pos.tile` gives the label of the tile you just crossed, even after `tractor.work()`. Moving left from the right edge of row 2 crosses `"R2 C5"` and stops at column 4. Before the first crossing and after changing rows, the tile is `None` in Python or `null` in TypeScript. In the parking yard all three values are empty.

Printing `tractor.position` shows the current row and grid line, starting at `R1 C0` at the entrance. After the left move above it prints `R2 C4` while `tractor.position.tile` still reads `R2 C5`. When parked it prints `Garage`.

Use `tractor.position.column` for numeric output or comparisons. In Python, write `2 < tractor.position.column` because MicroPython cannot order a number against a position object on its right. In TypeScript the position object itself is always truthy and strict equality with a number returns false.

Point at a tile to see its coordinates, or click or tap to keep it highlighted. With **Grid** or the field focused, use the arrow keys to move the highlight, Home and End to jump across the row, and Escape to clear it. Select **Grid** again to hide the overlay.

![The field grid highlights row 2, column 3 and shows its 16–24 m range](docs/screenshots/tile-grid.webp)

Both languages accept `Direction.Right`, `Direction.Left`, `Direction.Up`, `Direction.Down` and lowercase strings such as `"right"`. Up and down change rows at the same position. Use `tractor.move(row)` to select a specific row. To resume an incomplete row, loop over `tractor.route`, a list of directions that covers the remaining sections.

Open **Example scripts → Back and forth** to cultivate successive rows. After moving down once, read `tractor.route` again. On fresh soil the tractor crosses row 1 to the right, row 2 to the left, and repeats until the last row.

| Python and TypeScript | True when |
| --- | --- |
| `tractor.position.isRowStart` | At the left edge, column 0 |
| `tractor.position.isRowEnd` | At the right edge, column `field.size.columns` |
| `tractor.position.isFirstRow` | On the first row, including the field entrance |
| `tractor.position.isLastRow` | On the bottom row, where moving down would leave the field |

All four checks are false in the parking yard. The left and right edges stay fixed whichever way you drive.

```python
# After driving out with the cultivator attached
tractor.move(field.rows[0])
while True:
    if tractor.can_work():
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work()
        print(tractor.position.tile)
    if tractor.position.isLastRow:
        break
    tractor.move(Direction.Down)
```

In TypeScript, a single pass looks like this.

```ts
tractor.driveToField();
for (const direction of tractor.route) {
  tractor.move(direction);
  tractor.work();
}
```

Python uses MicroPython. TypeScript supports synchronous scripts with JavaScript syntax and optional type annotations. The runtime strips those annotations without type checking. Use camelCase in TypeScript, such as `row.needsWater`, `tractor.canWork(row, Crop.Wheat, true)` and `tractor.workPair(row)`. Use `console.log()` or `print()` for console output. Neither language needs imports.

Type `RowState.` or `Attachment.` in the editor to see the available choices. These names work in both manual and scheduled scripts without imports.

```python
if tractor.tool != Attachment.Cultivator:
    tractor.move(parking.get(3))
    tractor.attach()
tractor.drive_to_field()
for row in field.rows:
    if row.state != RowState.Soil:
        continue
    tractor.move(row)
    if tractor.can_work(row):
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work(row)
```

Check the planted crop with `row.crop == Crop.Wheat`, the current tool with `tractor.tool == Attachment.Seeder` and the model with `tractor.model == TractorModel.C65`. Use `Gear` for shop purchases such as `farm.buy(Gear.Sensor)`.

### Program a fleet

1. Open **Schedules → Operations → Set up wheat rotation** on a new farm. Check **Run every morning at 06:00**. Choose **Create wheat rotation**. Existing scripts keep their names and code.
2. On a new farm, choose **Preview** to check today’s work, then **Run all**. Your tractor cultivates and plants six rows. **Operations → Preview morning** shows the next day’s grain combine trip, bakery delivery and replanting. **Run morning** advances the farm by one day.
3. Pick a vehicle in the field or in **Machines**. Use **Run job** to test a single script. Edits save automatically, and plans use them on their next run. Use **Run field** to test a field plan or **Run farm** to call several field plans. The **API** tab and completions follow the selected script.

Each machine has its own tank, shift and linked scripts. Open **Schedules** to reach **Machines** and **Operations**. **Machines** lets you name units, link the same script to several machines, buy extras and transfer tractors between fields. **Operations** sets the order for sharing machinery and storage. Independent machines can work different rows at the same time. Select a job on the timeline to see its field, script and any waits.

See [Machine scripts and plans](docs/fleet-plans.md) for Python and TypeScript examples, machine IDs, priorities and how to switch from a single script. You can use these features from day one.

### Work with multiple files

Click a tractor or harvester to see its jobs in the editor. Click it again or choose **Global scripts** to return to your farm scripts. Use the adjacent picker to open a saved script, switch between the Python and TypeScript drafts or choose a different job. Name your script, choose a language and start typing in a blank editor. A new harvester script opens with a few comments about the `harvester` object. For a machine script or plan, **Start with** can also fill in an example. Creating a script leaves it unscheduled.

Use `machines.all` to list every owned vehicle, or `machines.tractors` and `machines.harvesters` to filter by type. Each vehicle has a stable ID and a `scripts` list. Choose **Run job** to test a machine script directly. To call a job from a global script, click its short ID above the editor. Choose **Copy run call**, then paste the call where you want the job to run. The ID survives a rename. Calls by name still work.

Click an underlined script ID in a run call to open the job. **Copy link to script** opens that job in the original save slot without running it. Use the separate share button to send someone a copy of the code [together with the jobs it calls](#share-scripts-with-their-dependencies).

Named files sit alongside `farm.py` and `farm.ts`. Examples and shared links open in those original drafts. Switching files keeps unfinished edits, even after reloading.

- **Run script** and **Preview** use the open script on the selected field.
- Edits to named files save as you type. Calls from other scripts, helpers and schedules use the latest text on their next run. Valid drafts left from before autosave are saved when you open the farm.
- While a file is empty or has an error such as broken syntax, the editor marks it **Empty** or **Needs a fix** and keeps your text. A call or schedule that reaches the file stops with an error that names it. Choose **Open** and the file name to jump there. Duplicating, exporting and sharing from **Saved scripts** use the last version without errors.
- **Use this script** in the Gemini coach saves the suggested fix in the file. Choose **Restore previous script** in the console to get your earlier text back before you reload.
- In **Schedules**, assign different files to each tractor or mark a file as **Helper**. Type `use(` in another file to see helpers in the same language.

Open scripts appear in tabs above the code. A shared job can have a tab for each vehicle that runs it. An orange dot marks a file that needs a fix before it can run. Close a tab with × to return to the previous script and keep your edits. In `farm.py` or `farm.ts`, Ctrl or ⌘ + S saves the draft as a named file.

### Buy the Farm computer

After supplying two different buyers, open **Shop → Farm → Farm computer** ($600) or call `farm.buy(Gear.Computer)`. One purchase covers every script, machine and farm in this save. It adds commands that read what the menus already show:

| Command | What it reads |
| --- | --- |
| `farm.orders` | Every order whose buyer milestone you have reached. Each has `buyer`, `needs`, `reward`, `due`, `available` and `recurring`. |
| `weather.forecast(2)` | Whether rain is forecast for the night after that day, from 0 for tonight to 6. |
| `unit.fuel`, `unit.minutes_left` | Live fuel and shift minutes of any machine from `machines.all`, `machines.tractor()` or `machines.harvester()`. |
| `fields.east.has_ripe()`, `has_soil`, `has_tilled`, `needs_water` | The state of any field from a farm plan. |

TypeScript uses `minutesLeft`, `hasRipe`, `hasSoil`, `hasTilled`, `needsWater` and `hasComputer`. `needs` maps each crop or product to its crates. `due` is the active order’s deadline, or the deadline you would get by accepting today. `available` matches `farm.can_accept(buyer)`.

A new season and a farm reset remove the computer. Reading one of these commands without it raises an error, so guard scripts you carry over:

```python
if farm.has_computer:
    best = None
    for order in farm.orders:
        if order.available and not order.recurring and farm.ready_for(order.buyer):
            if best is None or order.reward > best.reward:
                best = order
    if best:
        farm.accept(best.buyer)
    print("Rain tomorrow:", weather.forecast(1))
```

```typescript
if (farm.hasComputer) {
  let best: Order | null = null;
  for (const order of farm.orders) {
    if (!order.available || order.recurring || !farm.readyFor(order.buyer)) continue;
    if (!best || order.reward > best.reward) best = order;
  }
  if (best) farm.accept(best.buyer);
  console.log("Rain tomorrow:", weather.forecast(1));
}
```

These samples take the best-paying one-time order already in storage. Open **Example scripts → Farm computer** for a fuller version. It skips recurring orders and accepts the best-paying order that your storage and the current field can fill in time. It plans up to two harvests of wheat, carrots and corn per order and checks harvesters, seed money, free rows and storage space. Other crops and products must already be stored. The example only chooses the order, so grow and harvest the crops yourself or with another script. The **Ripe fields first** farm plan example uses the computer to rank fields.

The Farm computer replaces the Script workspace. Farms that bought the workspace own the computer, and `Gear.Workspace` still works in older scripts.

### Remember values and share functions

Open **Examples → Remember visits** in either language. Run it twice, then switch languages and run the other version. The count reaches three. **Schedules → Farm memory** shows the stored values and lets you clear them.

Each farm has one store so machines can coordinate. A later routine can read earlier writes in planning order, even when machines move in parallel. Use a separate key per field for private counters. This works in both languages:

```
memory.set("nextDay", farm.day + 2)
print(memory.get("nextDay", 0))
```

Keys are strings. Values can be finite numbers, strings, booleans, lists and string-keyed dictionaries up to 16 levels deep. The whole store fits in 8 KiB of compact UTF-8 JSON. A missing key returns the optional fallback, otherwise Python returns `None` and TypeScript returns `null`. Reads give you a copy. Call `set` again to save edits. Each write counts as a command. Preview leaves the farm alone, Stop keeps completed writes, and a failed routine loses its own writes. Farm backups include memory.

To reuse code, remove the last `visit()` call in **Remember visits**, save it as **Visits**, then check **Helper** on its saved script card. In a separate script in the same language, run:

```
use("Visits")
visit()
```

Put each `use` on its own line with the exact double-quoted name. Update callers after renaming a helper. Helpers can use other helpers without cycles. Each loads once before the caller in the same fresh scope, so choose distinct function names. Top-level commands run too. Only enable code you trust. Imported `.py` and `.ts` files start unassigned with Helper off. A [shared bundle](#share-scripts-with-their-dependencies) turns on only the helpers its own files load. Python classes can define `__init__` and ordinary methods. Imports and system access remain disabled.

## Debug a script

In the farm, practice or a challenge, click the dot beside a statement or press **F9** on that line. Use the same control to remove the breakpoint. Dots follow edits and last for the current session. To break inside a helper, open it in the editor, set a dot, then reopen the caller.

Choose **Run script**. A red dot pauses playback **before** the statement. Read the highlighted line, function and variables alongside the farm. **Line** advances one statement, even a calculation. **Continue** runs to the next breakpoint, including the next visit inside a loop. **Stop** keeps completed actions. By contrast, **Step** from an ordinary pause advances one farm action. When debugging you can stop between a move and its matching work call.

Select a frame in **Call stack** to see its recorded variables. Expand a row to inspect its state and crop. Add an expression such as `row.index + 1` or `count > 0` under **Watch**. Watches follow the selected frame across pauses in this workspace. They support recorded names, row details, simple array indexes, arithmetic and comparisons. Calls and assignments are disabled. An unavailable value may be out of scope or missing from the replay.

Planning still happens first. On a runtime error, the debugger tries to show the message and the variables at the failing statement, even without dots. Failed plans spend nothing. Syntax errors and timeouts have no snapshot. Scheduled mornings run as usual, so you can step over `farm.sleep()` but cannot pause inside an assigned routine.

The optional replay has its own 2.2-second limit and records up to 2,000 statements or about a million characters. It shows up to 20 bindings and abbreviates large or nested values. Game constants are strings, so matching strings also display as constants. If the trace runs out or replay differs, playback uses the original plan.

## Preview a script

Choose **Preview** beside **Run script**. The game checks the draft against your current farm, including any morning routines triggered by `farm.sleep()`. You can see the planned actions, shift time, fuel, balance, storage and missed orders before spending anything.

Select any action to inspect the farm at that moment. For example, follow sunflowers from a depot to home storage, then check when the oil press receives the shipment and when the oil becomes available to sell. The details show changes for all tractors finishing together. Selecting an action does not move the starting point for playback.

- **Edit** or Escape discards the plan. If the script fails, go back to the editor and check the highlighted line.
- Select an action to see where each tractor will be, how much fuel it will have and what will change in storage and cash. The arrow keys move through actions. Home and End jump to the first and last. Actions that finish together show their combined result. Inspecting an action leaves the farm unchanged.
- **Run one step** commits the first action and pauses. On a new farm that drives the tractor to the cultivator. Keep selecting **Step** to attach it, drive out and cultivate the first 8 m. A horizontal move and its matching work call play together. Tractors finishing at the same instant also stop together.
- **Run all** plays the exact plan you reviewed. During manual playback, pause to step through the remaining actions, **Resume** to continue, or **Stop** to keep only completed work.

Open **Fields & tractors** to see all five sections of every row. Select a row to check remaining sections, estimated time and blockers. **Follow tractor** returns to the current row. If you interrupted planting, `row.seed` gives the crop you already paid for. Finish with that seed to avoid starting a different crop on the same row.

## Parking yard and tools

Each field has a parking yard west of the field. A new farm starts with eight numbered spots. The tractor waits in spot 1 without a tool, the grain combine in spot 2, and the cultivator, seeder and sprayer in spots 3 to 5. No spot is reserved for one kind of equipment. The yard grows by two spots at a time as you buy machines, so there is always room for everything plus one spare.

Click a machine or tool to see what it is. The card for a parked tractor or harvester lets you move it to another free spot. **Fleet** lists every spot in the yard.

```python
tractor.move(parking.get(4))  # the seeder starts in spot 4
tractor.attach()
tractor.drive_to_field()
# ... plant ...
tractor.park(parking.get(7))
tractor.detach(Attachment.Seeder)
tractor.park(6)
```

| Python | TypeScript | What it does |
| --- | --- | --- |
| `parking.all`, `parking.get(3)` | `parking.all`, `parking.get(3)` | List the spots or pick one by its painted number, starting at 1. |
| `spot.number`, `spot.is_free`, `spot.tool`, `spot.machine` | `spot.number`, `spot.isFree`, `spot.tool`, `spot.machine` | What is in a spot. `machine` is a machine ID. |
| `tractor.move(spot)`, `tractor.park(spot)` | `tractor.move(spot)`, `tractor.park(spot)` | Drive to a spot. `park` also takes a number. Without one it returns to the last spot, or the first free one. |
| `tractor.attach()` | `tractor.attach()` | Pick up whatever tool is in this spot. Fails if there is none or the tractor already has one. |
| `tractor.detach()`, `tractor.detach(tool)` | `tractor.detach()`, `tractor.detach(tool)` | Leave the tool in this spot. |
| `tractor.spot`, `tractor.is_parked`, `tractor.tool` | `tractor.spot`, `tractor.isParked`, `tractor.tool` | Where the tractor is and what it tows. Empty values are `None` or `null`. |
| `harvester.spot`, `harvester.is_parked` | `harvester.spot`, `harvester.isParked` | Where the harvester is. `spot` is empty in the field. |
| `harvester.move(spot)`, `harvester.park()`, `harvester.park(spot)` | `harvester.move(spot)`, `harvester.park()`, `harvester.park(spot)` | Return to the harvester’s spot or choose another. |

Only a tractor without a tool can enter a spot that holds one. A tractor in the field frees its spot. Harvesters keep theirs during a trip. Attaching costs the usual hitch time. Detaching and moving between spots are free.

Every tractor brings its own set of three tools, and any tractor on that field can use them. Harvesters serve every field, so each field's yard keeps a spot for them.

There is no command that finds or fetches a tool for you. Your script names the spot number, and `tractor.attach()` takes whatever is there. Keep each tool in a fixed spot so the same numbers work on the next run. The example scripts fill in the numbers where your tools are now. Older scripts that call `tractor.attach(Attachment.Seeder)` need this change, and those that used `Attachment.Harvester` should call `farm.harvest(crop)`. Farms saved before the parking yard keep the tool their tractors had attached. Practice and challenges keep their own starting tools, the older `tractor.attach(tool)` call and no parking spots.

## Plan production

The clock shows the selected tractor’s shift, from 06:00 to 18:00. An A84 takes 36 minutes per 40 m pass. Each tractor has its own shift. All fields share the day, money and active order. Each farm stores its harvest locally. Editing and changing playback speed cost no game time.

Manual runs bring each tractor they use back to the parking yard at the start and end. When a script that used the tractor finishes, it drives home for the usual travel time (8 minutes for an A84), or whatever is left of the shift. If you stopped the last run or a scheduled script left it in the field, it drives home at the start instead. Crops, cash, the clock, fuel and the attached tool stay as they are. A trip at the start waits until the script first uses the tractor or checks its position or remaining time, so a script that only sells or calls `farm.sleep()` leaves it where it is. Scheduled scripts continue from where the tractor stopped, and it keeps its position overnight.

Call `tractor.drive_to_field()` to reach the field entrance. Use explicit moves to change rows. Group rows by tool to save trips. To plant after cultivating, use the following sequence.

```python
if tractor.tool != Attachment.Seeder:
    if tractor.tool == Attachment.Cultivator:
        tractor.park(3)
        tractor.detach()
    tractor.move(parking.get(4))
    tractor.attach()
tractor.drive_to_field()

for row in field.rows:
    if row.state != RowState.Tilled:
        continue
    tractor.move(row)
    if tractor.can_work(row):
        for direction in tractor.route:
            tractor.move(direction)
            tractor.plant(row)
```

Update older scripts to include these trips and explicit tool changes. Helpers like `tractor.plant(row)` require the matching tool. A standard seeder needs a cultivated row. Check `tractor.in_field` or `tractor.is_parked` (`tractor.in_garage` still works) in manual and scheduled runs. Each trip is a separate save point. Repeating a trip at its destination costs nothing. Budget `tractor.change_minutes` for the return and hitch, then `tractor.travel_minutes` to drive back out. Only horizontal steps consume fuel.

| Crop | Unlock | Seed per row | Growth | Water |
| --- | --- | ---: | --- | --- |
| `Crop.Wheat` | Start | $25 | 1 night | Included at planting |
| `Crop.Carrot` | Supply 1 buyer | $40 | 2 nights | Included at planting |
| `Crop.Corn` | Supply 2 different buyers | $60 | 3 nights | Water before night 3 |

Starter crops yield one crate per row at normal fertility. A greenhouse doubles the harvest. A dry row pauses growth until watered. Check `row.needs_water`, use `tractor.water(row)`, or install drip irrigation. A moisture sensor unlocks `row.moisture`. The field report shows individual rows, expected harvest days and tractor assignments.

- **Contracts** shows how many crates are stored, growing and ready to harvest. Expand the progress bar to see unlocks, your delivery record and the buyers still waiting for their first shipment. Supply all 19 for a gold trophy in Contracts and the option to [start a new season](#start-a-new-season). Each buyer takes one shipment per pickup window. A late order closes and the crops stay yours. A supermarket order includes a planting day and renews every three days after the first pickup window.
- **Storage** holds 24 raw crates at home. Buy a silo for 150 slots and a warehouse for 320. Finished goods stay at their plants. Expand a crop’s seven-day price outlook to plan a sale. **Sell surplus** keeps the crates reserved for the current order. Selling reserved crates or sending them to a plant by hand requires confirmation. Scripted sales still use the quantity you specify.
- **Storage → Cash flow** shows the last seven game days of deliveries, market sales, seed, purchases and operating costs such as fertilizer, freight and processing. Select a day to see its closing balance. Older farms start recording with the next transaction. The upgrade budget leaves enough cash to plant wheat across all owned rows.
- **Shop** sells tractors, two-row expansions, equipment and new fields. Purchases leave enough cash for a full planting of wheat.
- **Fields & tractors** opens from the tractor panel. East Field unlocks after supplying two different buyers, South Field after four. Each includes its own tractor. Switch fields during playback to follow another tractor.

### Plan an order from code

**Example scripts → Check demand** compares every crop with your current order. `farm.need(Crop.Wheat)` counts crates still missing from storage. `farm.shortage(Crop.Wheat)` also credits depots, ripe crops and growing rows projected to be ready on time, across every field. Thirsty crops can fall behind if you leave them dry. Incomplete planting counts only after the row is finished.

Use `farm.sow_by(Crop.Wheat)` in Python or `farm.sowBy(Crop.Wheat)` in TypeScript to check the last planting day. It can be in the past. Crops outside the order return `None` or `null`. Check the planting window separately. `field.crates_per_row` or `field.cratesPerRow` gives the base yield for starter crops. Use `row.crates` for the projected yield including soil, fertility, weeds and greenhouse effects.

### Sow in one pass

After supplying two different buyers, open **Shop → Field upgrades → Direct drill**. The $2,100 upgrade fits the selected field’s seeder. With it, each horizontal move and work call prepares and plants one 8 m section of bare ground. A row you already started cultivating still needs the cultivator to finish that job.

Both languages expose `field.drill`. Load the **Direct drill** example for a single-row implement, or choose **Show a solution** on a planting objective for compatible wide implements. Check `row.seed` before resuming an interrupted pass. The first section pays for the row and the fifth starts crop growth. Reload the latest **Daily routine** example to use the upgrade in an existing schedule.

![The equipment catalog showing three tractors, two farm expansions and seven field upgrades, including the direct drill](docs/screenshots/equipment-catalog.webp)

## Plan a rotation

**Crops** shows the next seven nights and all 20 crops. Select a crop to see the projected harvest and seed cost on the open rows of this field. **Load planting script** puts the plan in your editor. Running it takes real shift time. If you run out, resume on the next shift. You can edit the script to plant just a few rows.

| Different buyers supplied | New crops |
| ---: | --- |
| 0–2 | Wheat, carrots, corn |
| 3 | Soybeans, potatoes, sunflowers, barley, oats, peas |
| 4 | Canola, sugar beets, rice, tomatoes, lettuce, onions |
| 5 | Cotton, sugarcane, strawberries, grapes |
| 6 | Apples |

- Spring, summer, autumn and winter each last seven days. The calendar limits planting only. A greenhouse allows year-round sowing and doubles yields. The three starter crops are always in season.
- Rain adds 50 moisture before the night’s water use. Rice needs 45 each night, sunflower and canola 20. A dry row keeps its progress. Check `weather.rain_expected` before using the sprayer.
- Each row has loam, sand or clay. A preferred soil earns one extra crate. Fertility of at least 85 gains one, below 35 loses one. Harvest costs 10 fertility, or 20 for the same crop again. Peas and soybeans restore 30 instead. Fertilizing adds 40 for $20 before ripening.
- A specialty crop gets weeds when it repeats or the soil is a poor match. Weeds cost one crate. The minimum harvest is one crate before the greenhouse multiplier. Inspect `row.crates` in a script or open **Fields & tractors**. Care scripts in **Crops** use time and fuel.
- The grain combine comes with the farm. Buy the other 13 machines once per farm under **Shop → Harvesters** before planting their crops. The shop keeps enough cash for wheat seed on every row. **Crops → View harvester** opens the matching listing.
- Scripts can buy these machines too. `farm.buy_harvester(Crop.Carrot)` buys the machine that harvests that crop, at the shop’s price and with the same seed reserve. Check `farm.has_harvester(crop)` and `farm.can_buy_harvester(crop)` first. TypeScript uses `buyHarvester`, `hasHarvester` and `canBuyHarvester`. The machine is ready in the same run. As in the shop, you can buy a machine before its crop unlocks, so check `farm.unlocked(crop)` as well. The **API** tab lists each crop’s machine and its price.
- Open **Fleet** to dispatch a [harvesting machine](docs/harvesters.md) now or set a 06:00 route. A scheduled field plan takes over that field’s harvesting. In a free Python or TypeScript script, `farm.harvest(Crop.Wheat)` collects the current field’s ripe wheat with the grain combine. The tractor keeps its position, tool, shift and fuel.
- In a harvester script, `harvester` takes the same driving commands as `tractor`, such as `harvester.drive_to_field()`, `harvester.move(row)`, `harvester.work()` and `harvester.park()`. See [Drive a harvester](docs/fleet-plans.md#drive-a-harvester).
- Pick lettuce and strawberries within two days of ripening, tomatoes within three, onions within six. Stored crates last the same number of days from harvest. A lot expiring on day 8 must leave by the end of day 7. Sales and deliveries take the oldest first. Planting perishables or perennial fruit keeps $25 for wheat in case a crop spoils or you clear it.
- Strawberries, grapes and apples regrow in two, three and four nights respectively. Clearing those rows removes the plants and any remaining fruit.

## Run a processing plant

Each plant is shared by the business. In **Production**, select a product and build its plant. A batch uses two raw crates, one truck slot and one plant slot. Freight costs $10 per batch. Eight batches fit on the shared truck each day.

| Product | Facility | Raw crates | Buyers | Build | Fee per batch | Processing |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `Product.Flour` | Flour mill | Wheat | 3 | $1,800 | $30 | 1 night |
| `Product.Oil` | Oil press | Sunflowers or canola | 3 | $2,600 | $45 | 1 night |
| `Product.Sugar` | Sugar factory | Sugar beets or sugarcane | 4 | $3,200 | $50 | 2 nights |
| `Product.Wine` | Winery | Grapes | 5 | $5,200 | $80 | 3 nights |
| `Product.Fabric` | Textile mill | Cotton | 5 | $4,500 | $70 | 2 nights |

1. **Ship** six batches of wheat on day 1. Twelve crates leave storage and six mill slots are reserved.
2. On day 2, **Process** the six waiting batches. Each plant can start six batches per day and hold 24 in total across transit, waiting, processing and finished stock.
3. On day 3, six flour crates are ready. **Sell** at the current price, or deliver to the artisan bakery for $2,400. The sale or delivery frees the slots.

The **Load … script** button generates a daily routine in the selected language. It can build the selected plant once, deliver ready contracts, sell surplus, process inputs and ship spare crops. Assign it to one tractor or add it after your harvest logic. The routine uses `farm.target(item)` to protect the full order quantity. `farm.need(item)` only counts the shortfall. Manual sales and shipments can consume stock you need for an order.

## Manage three farms

Buy East Field and South Field, then open **Shop** to expand. Each new farm adds two fields, two A84 tractors and a shared 96-crate depot. Choose a field from the map selector or **Fields & tractors**. A harvest fills that farm’s store.

| Farm | Fields | Different buyers | Cost |
| --- | --- | ---: | ---: |
| Home | North, East, South | 0, 2, 4 | Included, $2,400, $4,500 |
| Riverbend | Brook, Marsh | 6 | $12,000 |
| Highmoor | Ridge, Vale | 9 | $22,000 |

**Storage → Farms & logistics** shows assignments, the past 28 days of cash changes and each depot. Haul a crop or collect whatever fits. Regular pickup can send 36 crates home daily from each depot, separately from the processing truck. Automatic routes run after spoilage and before scripts at dawn. They move the earliest expiries first. A transfer keeps the original expiry day. Only home storage and finished goods can fill an order.

- Open **Crops** to compare the estimated return per night on this field’s open rows, after seed and standard upkeep for those rows, at today’s demand. Prices change daily. Each raw crop has 12–22 full-price slots per day. Each finished product has 4–9. Additional crates sell for 65% of that day’s price, rounded per crate. Contract payouts are fixed.
- Each spot sale cuts tomorrow’s price for that item by 5 percentage points per raw crate or 10 per finished product, up to 60%. A day without selling that item restores 12 points. For example, selling six wheat crates cuts tomorrow’s wheat price by 30%, while carrots are unaffected. Check **Storage** for the seven-day outlook.
- Once you supply three different buyers, upkeep costs $16 per row each night, plus $35 for greenhouse heating and $8 for irrigation on equipped rows. **Storage → Cash flow** shows tonight’s charge and records it under operating costs. Upkeep leaves enough cash to plant wheat on every row and any shortfall is waived. If you have less than $25 and no crops or paid seed in the ground, wait one night for seed aid to bring you back to $25.
- Build the warehouse for $7,200 after six buyers and a silo. The port authority needs Riverbend, a flour mill and 232 crates within 21 days for $45,500. The national retailers need Highmoor, the oil press, sugar factory and textile mill. Deliver 320 crates within 28 days for $63,000. Plan for seasonal inputs and processing time before accepting.
- In scripts, `farm.stock(item)` reads home or finished stock. `farm.local_stock(crop)` reads the store that receives this field’s harvest. `farm.sowing_need(crop)` estimates remaining sowing needs including depots, growing rows and planned production. Check travel and processing separately. A remote script can use `farm.set_route(True)` or `farm.collect()`. TypeScript uses `farm.sowingNeed(crop)`, `farm.localStock(crop)`, `farm.setRoute(true)` and `farm.collect()`.

### Team up at a depot

Schedule **Harvest** on Brook Field and **Shuttle wheat** on Marsh Field, in either language. With 36 wheat crates at Riverbend, six ripe wheat rows on Brook and plenty of home space, regular pickup alone brings home 36. Marsh calls `farm.collect()` first, then carries the extra six for **42 crates home today**. Try the same pairing on Ridge and Vale at Highmoor.

In Python and TypeScript, call `tractor.park()` then `tractor.shuttle(Crop.Wheat, 6)`. Either tractor at that depot can carry 1–6 crates of one crop. A round trip costs 120 shift minutes even for one crate, plus any time needed to park. Save those minutes for fieldwork if the next pickup can wait. The tractor returns to its parking spot with the same tool. Step commits the whole trip. Stop during the trip leaves the load and shift unchanged.

Morning scripts reserve crates and home space in planning order, even when fieldwork plays in parallel. Each trip waits for preceding work to finish. A request that no longer fits reports how many crates can move. A failed routine loses its own actions and memory writes. Later routines still run against the remaining stock. To require a successful harvest first, end the harvester script with `memory.set("brook", farm.day)` and check that `memory.get("brook")` equals today's day before sending Marsh.

### Start a new season

Once all 19 buyers have been supplied on a farm (including existing completed saves), **Contracts** offers **Start a new season**. Choose one or more rule changes before starting, with each rule’s exact numbers shown up front:

| Rule | Enum | Effect |
| --- | --- | --- |
| **Dry climate** | `Rule.Dry` | Crops use 50% more water each night (38% for starter crops, up to 68% for rice). Rain adds +25 moisture instead of +50. |
| **High upkeep** | `Rule.Upkeep` | Nightly upkeep starts on day 1 and doubles ($32/row, +$70/row for greenhouses, +$16/row for irrigation). |
| **Tight market** | `Rule.Market` | Daily full-price demand is halved (6–11 raw crates, 2–4 finished goods). Extra crates sell at 50% instead of 65%. |
| **Compact code** | `Rule.Compact` | Every script you run or schedule (including helpers loaded with `use()`) must fit within 400 tokens in Python or 500 in TypeScript. Comments and spacing are free. |
| **More events** | `Rule.Events` | Farm events run at 3 per 7-day season (up from 2): frosts, gales and rush orders arrive every week after buyer 3. |

Your saved scripts, editor drafts and season history carry over. Schedules are off, and you can link machine scripts to your new fleet. Cash ($1,250), day 1, North Field (six rows), equipment, the Farm computer, plants, storage, farm memory and buyers reset so every new season is a fresh campaign from scratch.

Saving a new season in a new save keeps your finished farm untouched. Replacing the current slot asks for explicit confirmation and offers a one-click backup download first. Completed seasons, cleared rules, star ratings (one star per active rule) and the five-star **Master Season** badge for clearing all five rules together are recorded in **Contracts**, the main menu save cards and farm backups.

Scripts can inspect active season rules in both languages:

- `farm.season` and `farm.rules` give the season number and active rule IDs.
- `farm.has_rule(Rule.Dry)` / `farm.hasRule(Rule.Dry)` checks a specific rule (`Rule.Dry`, `Rule.Upkeep`, `Rule.Market`, `Rule.Compact`, `Rule.Events`).
- `weather.rain_moisture` / `weather.rainMoisture`, `farm.water_use(Crop.Corn)` / `farm.waterUse(Crop.Corn)` and `farm.code_limit` / `farm.codeLimit` expose the active numbers.
- Forecasts, crop margins, storage rates, upkeep totals, field reports and hints automatically reflect the active rules. Demo, Coding practice and Challenges are unaffected.

## Collect achievements

Each saved farm has a **Seed rack** in the dock, next to **Settings**. Every achievement is a seed packet, and the color of its edge shows the tier.

| Shelf | Packet | Tier | Goal |
| --- | --- | --- | --- |
| Campaign and growth | **Fresh Out of the Garage** | Bronze | Deliver 6 wheat crates to the Local bakery. |
| Campaign and growth | **Double Digits** | Silver | Supply 10 different buyers. |
| Campaign and growth | **Industrial Revolution** | Bronze | Build a processing plant. |
| Campaign and growth | **Vertical Integration** | Gold | Build all 5 processing plants. |
| Campaign and growth | **Cross the River** | Silver | Buy the Riverbend farm. |
| Campaign and growth | **Three-Farm Empire** | Gold | Own all 3 farms. |
| Campaign and growth | **AcreOS Legend** | Legend | Supply all 19 buyers in one season. |
| Coding and automation | **Hello, Furrow** | Bronze | Work every section of a whole field in one script run. |
| Coding and automation | **Hands-Off Morning** | Silver | Have scheduled scripts work 3 fields in one morning. |
| Coding and automation | **Full Orchestra** | Gold | Have scheduled tractors work all 7 fields across 3 farms in one morning. |
| Coding and automation | **Polyglot Farmer** | Silver | Work the land with a Python script and with a TypeScript script. |
| Coding and automation | **Clean Architecture** | Silver | Work the land with a script that loads a helper with use(). |
| Coding and automation | **Long-Term Memory** | Silver | Store a value with memory.set() and read it with memory.get() on a later day. |
| Coding and automation | **Autonomous Week** | Gold | Let schedules run 7 mornings in a row, with a scripted delivery and no help from you. |
| Crops and industry | **Botanist** | Gold | Harvest all 20 crops. |
| Crops and industry | **Perennial Harvest** | Silver | Harvest strawberries, grapes or apples from a row that has grown back. |
| Crops and industry | **Sommelier** | Silver | Supply the Vineyard hotel with wine. |
| Crops and industry | **Haute Couture** | Silver | Supply the Tailor’s workshop with fabric. |
| Crops and industry | **Greenhouse Effect** | Silver | Harvest a crop in a greenhouse outside its season. |
| Crops and industry | **Peak Fertility** | Gold | Harvest every row of one field without weeds and on its preferred soil. |
| Crops and industry | **Silo to Warehouse** | Silver | Build the silo, then the 320-crate warehouse. |
| Machines and money | **Full Garage** | Silver | Own all 3 tractor models. |
| Machines and money | **Machinery Collector** | Gold | Own all 14 kinds of harvester. |
| Machines and money | **84 Rows Strong** | Gold | Expand all 7 fields to 12 rows. |
| Machines and money | **Six-Figure Farmer** | Gold | Reach a balance of $100,000. |
| Machines and money | **Conveyor Belt** | Silver | Turn on automatic pickup at Riverbend and Highmoor. |
| Weather and seasons | **Frostproof** | Silver | Get through a frost with at least 6 growing rows and none set back. |
| Weather and seasons | **Batten Down the Hatches** | Silver | Get through a gale with 6 planted rows, none of them ripe, and every tractor parked. |
| Weather and seasons | **Express Delivery** | Silver | Deliver 3 rush orders. |
| Weather and seasons | **Spotless Record** | Legend | Supply all 19 buyers in a season with no missed orders and no spoiled crates. |
| Weather and seasons | **Grandmaster of the Soil** | Legend | Supply all 19 buyers in a season with all 5 rules on. |

The sixth shelf holds five **secret packets**. They show only a hint until you find them.

Sealed packets show the goal and, where it can be counted, how far you are. Open a found packet for a 1200 × 630 card and share it:

- **Copy image** and **Save image** give you the card as a PNG for Discord, chats or a post.
- **Post on X** and **Facebook** open a post with a link to the card's own page.
- **Copy link** copies that link.

Anyone can open the link without a save. It shows the card and a button to play. You can leave the farm name and the farm seed off the card, which also leaves them out of the link. The preview that X and Facebook show is a general picture of the packet, without your farm's details.

Packets are stored in the farm's save and its backups, and they carry over to a new season. Resetting a farm removes the ones found in the current season. Farms from before achievements get every packet their records still prove. The demo farm, Coding practice and Challenges have no packets.

## Choose a tractor

Select a field and open **Shop**. Choose equipment or a farm expansion to inspect it in 3D. The Farm computer has a zoomable illustration. Drag to rotate, scroll or pinch to zoom, and use **Reset view** to return to the starting angle. With the 3D view focused, use the arrow keys to rotate, **+** and **−** to zoom, and **Home** to reset. **Q** and **E** switch items.

Select a tractor. Choose an engine upgrade or compatible wide implements in the workshop, check the total and select **Buy & equip**. Use **Buy upgrades** on your equipped tractor. Escape returns to the catalog, then to the farm. A purchase unlocks the model for the whole farm. Use **Equip** to switch any field for free, including back to its starter A84. The field keeps its attached tool, upgrades, remaining fuel, shift progress and schedule.

| Model | Price | HP | Minutes per 40 m pass | With engine upgrade | Minutes per trip / hitch | Fuel per pass | Wide implements |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| A84 all-rounder | Included | 84 | 36 | 24 | 8 / 4 | 2 L | Optional |
| C65 compact | $2,500 | 65 | 30 | 20 | 4 / 2 | 1 L | Incompatible |
| H180 heavy | $12,000 | 180 | 24 | 16 | 10 / 5 | 4 L | Optional |

Each tractor starts the day with 60 L. If the tank cannot cover the next pass, refilling adds 12 minutes to that pass and costs no cash. A pass that would overrun the shift is refused. Changing tools uses no fuel. Wide implements let `tractor.work_pair(row)` work one section of two adjacent rows at once. The C65 stores any installed wide gear until a compatible model returns.

Manual and scheduled Python can check `field.wide`, `tractor.model`, `tractor.fuel`, `tractor.fuel_per_pass`, `tractor.attach_minutes` and `tractor.pass_minutes` (including any refill). Use `tractor.can_work(row, pair=True)` before pairing rows. In TypeScript, use `tractor.fuelPerPass`, `tractor.attachMinutes`, `tractor.passMinutes` and `tractor.canWork(row, Crop.Wheat, true)`. For travel and location, use `tractor.driveToField()`, `tractor.inField`, `tractor.inGarage`, `tractor.travelMinutes` and `tractor.changeMinutes`.

## Automate the mornings

1. Open **Schedules → Load daily routine example**. The example harvests, delivers a ready order, waters dry rows and replants. Change `Crop.Wheat` to another unlocked crop to specialize a field.
2. Open **Schedules**, name the script and choose **Save & schedule**. Use **Save** for a library copy without an assignment. A saved program can serve multiple fields. Each field gets one morning assignment, either a tractor script or a [field plan](docs/fleet-plans.md) that calls several machine scripts. Saved programs remember their language. A Python tractor and a TypeScript tractor can work together.
3. Choose one to seven mornings and **Preview**. This checks only the assigned scripts, even if `farm.py` or `farm.ts` contains unfinished code. The preview stops for a delivery, an order ready or due, full storage or an error. **Back** returns to the same schedule without advancing the day.
4. Choose **Run all** to play the previewed mornings or **Run one step** to advance to the first morning and pause. You can also use **Run schedule** directly for up to 28 mornings. You can keep editing while routines play. Edits apply from the next run. Use **Update** to replace another saved script with the text in your editor, or choose **Manual** to suspend an assignment.

After scheduled work finishes or stops, choose **Run report** beside the Console. Expand any recorded morning to see each machine’s script, completed sections and rows, harvests, transactions and errors. The report keeps up to 30 mornings from the last run in this session. It excludes actions you stopped before they finished.

In **Saved scripts**, expand **Code** to read a routine without changing the editor. **Rename** keeps its tractor assignments. **Duplicate** creates an unassigned copy in the same language, so you can test changes without touching the original.

To bring one routine to another farm, expand its **Code** and choose **Download**. On the other farm, open **Schedules → Saved scripts → Import** and select the `.py` or `.ts` file. Review the code and name, then choose **Add script**. The new copy starts unassigned and leaves both editor drafts alone. Assign it to a tractor only when you want it to run.

To share a script as a URL, use the link button in the editor toolbar (in a farm, the demo, or Coding practice) or **Copy link** inside an expanded saved script. The script and its language are stored in the `#` fragment so they are never sent to the server, supporting scripts up to the 12,000-character limit. Opening a script link always shows the code for review first—nothing runs automatically, and no draft or saved farm is overwritten unless you choose to add it to Saved scripts, load it into the editor, or open it in the demo editor.

The schedule runs when you advance game time. Closing the tab pauses the farm. Each morning resets shifts and grows crops before running assigned scripts. Runs of up to seven mornings animate passes and stop for deliveries, deadlines, full home storage or script errors. Fast runs of 14 or 28 mornings save one complete morning at a time and continue through deliveries and due dates. They stop after a missed order or script error. Use `farm.sleep(n)` in a manual free script to advance the specified number of days, including any scheduled work. Machine scripts, plans and daily routines cannot advance the day.

Choose **Schedules → Load Farm manager**, save it and assign it to your home field. This Python or TypeScript starter grows wheat for the bakery and stand. Buy the carrot top-lifter for the grocer and the corn combine to add corn to the rotation. Then it compares `farm.margin` to rotate corn, carrots and wheat, and sells surplus immediately. Crops needed for an active order come first. Try adding soybeans or peas to restore fertility, waiting for price recovery or adding a production line. You’ll need your own strategy for later orders and remote farms.

If six days of crops barely cover their seed and upkeep while one item sells at least 40% below its usual price, the field view shows **Income has stalled**. Select it to see which price fell and to load the current Farm manager. Saved scripts never change on their own, so choose **Update** on your saved copy to use it.

If a saved **Daily routine** predates section movement, open **Schedules** and expand **Review update**. Read the proposed code, then choose **Apply Daily routine** or switch that tractor to **Manual**. Assigned copies of the old built-in examples pause day advancement until you choose. This only recognizes the original examples and their crop choices. Custom routines keep their code and need explicit moves.

To take orders automatically, open **Example scripts → Rotate wheat buyers**. Add the example to the end of a wheat routine to ship a ready order and choose between the bakery and roadside stand. The example alone only handles orders.

`farm.buyer` identifies the current buyer. If the farm is free, check `farm.can_accept(Buyer.Bakery)` in Python or `farm.canAccept(Buyer.Bakery)` in TypeScript before calling `farm.accept(Buyer.Bakery)`. Both languages respect unlocks and pickup windows. The supermarket keeps its contract after delivery. `farm.cancel()` ends the active order in either language, with the same effect as **Cancel order** in **Contracts**. Your stock stays in storage. That buyer is unavailable for the rest of the day, or until its next pickup window if you already delivered. Check `farm.buyer` first, because cancelling without an order is an error.

**Example scripts → Sell surplus** sells wheat left at home after reserving the full current order. With no order, all wheat at home is surplus. Both languages support `farm.surplus` and `farm.price` for crops and finished goods. For example, `farm.surplus(Product.Flour)` counts unreserved flour at the mill. `farm.price(Crop.Wheat)` gives the price of the next crate after today’s sales. Pass a whole number from 0 to 6 for the Storage outlook. Tomorrow’s price, `farm.price(Crop.Wheat, 1)`, includes today’s sales. The outlook assumes no further sales. In both languages, `farm.discount(Crop.Wheat)` gives today’s percentage cut from earlier sales, `farm.upkeep` gives tonight’s farm-wide charge at the current balance, and `farm.margin(Crop.Wheat)` includes standard upkeep on the open rows for the crop’s growth time.

```python
surplus = farm.surplus(Crop.Wheat)
if surplus > 0:
    farm.sell(Crop.Wheat, surplus)
```

**Stop** keeps completed sections and skips the rest of the run. To finish an interrupted morning, load a state-aware saved routine and run it manually. Each save keeps its own farm, draft, program library, assignments, field selection, speed and camera preference. Existing single-field saves retain their crops, upgrades, finances and editor contents.

Open **Settings** with the gear at the right end of the bottom bar. Choose **Quit to main menu** to save and return to the title screen. During a run, **Stop run & quit to main menu** saves completed sections and skips the rest. Choose **Manage save & exit** to open the farm’s save details, where you can rename or delete it.

### Share scripts with their dependencies

When a script is a machine script or a plan, or it calls saved jobs or loads helpers, **Copy link** and **Download** include its role, its machine type and every saved job and helper it needs. **Download** then saves one `.acreos.json` file, which you open with the same **Import** button. A bundle holds up to 20 scripts and 48,000 characters. It follows `use()` calls, `.run()` calls with a quoted name or ID, and script IDs stored as text. It cannot follow job names built at run time. A farm plan travels without the plans scheduled on your fields. Plain scripts still use the original link format and `.py` or `.ts` files.

The review lists every included file and where it will go. Adding the bundle gives each job a new ID, renames files whose names are taken and updates the references between the imported files. Jobs are linked to a tractor on your current field or to one of your harvesters, preferring the same machine or model. Plans stay unscheduled and nothing runs. Helpers that the bundle loads arrive turned on. An imported helper or job never takes a name that your own scripts or drafts already call, so only the reviewed files use it. Parking spot numbers stay as the sender wrote them, so check them before you run.

The demo accepts the whole bundle. Practice and challenges hold one script, so you choose which file to load there.

## Visual debugging demo

On a new farm, open **Example scripts** (the folder icon), choose **Debug skipped rows** and select **Run script**. Choose **Field overview** to check coverage. The dark strips are the rows you cultivated. The console lists the three you missed.

![TypeScript skips every other row, leaving rows 2, 4 and 6 untilled in the field overview](docs/screenshots/skipped-rows.webp)

In Python, `field.rows[::2]` takes every other row. In TypeScript, `if (row.index % 2 === 1) continue;` skips the same rows because indexes start at zero. Remove the slice or the index check and run the script again. The soil check keeps the tractor on rows 2, 4 and 6.

Choose **Gemini coach** above the console. The dialog shows the relevant code and a question. Select **View rows** or press **Escape** to inspect the field and edit your loop. The eye button beside **Gemini coach** hides or restores the outlines. Reopen the coach to review your answer or use **Review fix** → **Use this script**. Run the script again to check your work.

### Optional Gemini setup

Live assistance is off by default. Local hints work without Google sign-in, age confirmation or an API key. Opening the coach checks availability and account status without uploading the script or capturing a field image.

When enabled, choosing **Diagnose with Gemini** in a farm asks guests to sign in with Google inside the coach dialog. The current browser farm stays local. Players must then confirm they are at least 18 and select **Diagnose with Gemini** in the dialog. Cancelling leaves local hints available. AcreOS stores the confirmation timestamp against the verified Google account ID in SQLite, without collecting a birth date. It remembers the choice across sessions and devices. The dialog says that continuing sends the current run to Gemini. Once sign-in and confirmation are complete, AcreOS starts the diagnosis the player asked for. Cancelling sends nothing.

**Diagnose with Gemini** sends the current script, the saved scripts it calls, your machines with the names and IDs of their linked scripts, farm report (including a summary of the last run, recent log entries and errors) and a field image when WebGL is available to the server for analysis by Google Gemini. Use only scripts and logs you are comfortable sharing. If the suggested fix fails its [test](#tested-fixes), AcreOS sends the error back once for a second attempt. The server defines the question. No suggestion runs on your farm automatically.

Before enabling live assistance, review the [Gemini API terms](https://ai.google.dev/gemini-api/terms), including audience eligibility and regional billing requirements. Self-declaration records a player's statement. It does not verify age or establish that a mixed-age application qualifies. Leave the feature disabled until eligibility is resolved.

For an eligible installation, configure [Google sign-in](#google-sign-in-and-cloud-saves) and the shared persistent database, then set `ACREOS_GEMINI_ENABLED=true` and `GEMINI_API_KEY` in the server environment or in `apps/game/.env.local` for development. Restart the server. Optionally set `GEMINI_MODEL` to a multimodal model supporting structured output. Keep keys on the server. Set the flag to `false` and restart to disable live calls without affecting saves.

The server allows 15 requests per Google account and 300 across the site per UTC day, with 8 seconds between requests per account. It counts dispatched requests even if the provider fails. The SQLite usage record holds the most recent usage day, count and last request time for each account. At the limit or during an outage, players can still use local hints. The coach says whether they need to wait a few seconds or until the daily reset, and whether Gemini timed out, was busy or failed for another reason. Change the daily limits with `ACREOS_GEMINI_ACCOUNT_DAILY_LIMIT` and `ACREOS_GEMINI_SITE_DAILY_LIMIT`, and the wait between requests with `ACREOS_GEMINI_COOLDOWN_SECONDS`. A blank or invalid value keeps the default, `0` on a daily limit refuses every request, and `0` on the cooldown removes the wait.

Each successful diagnosis allows one second attempt within two minutes, from the same browser session. The server keeps the original request and the first fix in memory for that time and accepts only an error message of up to 500 characters from the browser. The second attempt passes the same access checks, skips the 8-second wait and does not use another of the player's requests. It counts toward the site limit.

#### Guest diagnoses in the demo

In the [debug demo](#debug-the-harvest-with-gemini) and the first three [coding practice](#get-help-from-the-coach-in-practice) exercises, players can try live Gemini without a Google account. Farms and later practice exercises still require Google sign-in. Guests tick the same 18+ confirmation once for both areas. AcreOS stores its timestamp against the anonymous browser session, which lasts 24 hours from then, and checks it on every guest request. Signing in later does not carry it over to the account.

The server allows 6 guest diagnoses per session and 200 across the site per UTC day, with 8 seconds between requests per session. Change the guest limits with `ACREOS_GEMINI_GUEST_DAILY_LIMIT` and `ACREOS_GEMINI_GUEST_SITE_DAILY_LIMIT`. Guest requests also count toward the site limit above. A second attempt after a failed fix does not use one of the guest's 6 diagnoses, but it counts toward the shared guest limit and the site limit. Guests report that failure as a short error, a crate count or bounded exercise feedback. When the guest allowance runs out, the coach offers Google sign-in. AcreOS stores no IP addresses, so clearing cookies starts a new session within the shared limit of 200.

The [guest handler](apps/game/src/server/guestCoach.server.ts) accepts only the demo scenario and the first three practice exercises (`sections`, `water` and `quota`). On `/debug` it builds the farm report from the demo's six rows and a few checked values, such as row states, the rows the last run worked, the error and eight short log lines; in practice it builds the exercise context on the server. Guests can send scripts up to 2,000 characters and no field image. Guest access is on whenever live assistance is. Set `ACREOS_GEMINI_GUESTS_ENABLED=false` and restart to require sign-in everywhere.

#### Gemini calls and logs

The default model, `gemini-4-hydrogen`, diagnoses at the `medium` thinking level. Set `GEMINI_THINKING_LEVEL` to `low`, `medium`, `high` or `xhigh` to change it. For other Gemini 3 and 4 models listed in [`geminiTransport.server.ts`](apps/game/src/game/geminiTransport.server.ts), an unsupported level moves to the nearest supported one. Unlisted models, including Gemini 2.5, get no thinking setting and use their own default. Each call may use up to 32,768 tokens for thinking and output combined.

The server gives Gemini 45 seconds in total. After a rate limit or a temporary server error from Google, it retries once if enough time remains. The retry does not count as a second request. The browser waits 55 seconds, so let any proxy in front of the game keep `/api/coach` open for at least that long.

Every call writes one JSON line with `"event":"gemini_call"` to the server log. It holds the outcome, failure reason, HTTP status, finish reason, latency, model, thinking level, number of attempts and token usage. It never holds scripts, reports, images, model output, account details or keys.

To check a key or a new model, run `GEMINI_API_KEY=... node apps/game/benchmarks/gemini-smoke.mjs`, or `node --env-file=apps/game/.env.local apps/game/benchmarks/gemini-smoke.mjs`. This sends the two `/debug` starters to Gemini as live requests and prints the latency and whether each fix harvests all six crates. For a broader evaluation across 15 debug, practice and multi-file farm faults, including second-attempt recovery and p50/p95 latency, run `GEMINI_API_KEY=... node apps/game/benchmarks/gemini-eval.mjs`. `pnpm test` runs neither live benchmark over the network.

## Main menu

| Saved farms | Model gallery |
| --- | --- |
| ![AcreOS main menu with Continue selected for the Clover Creek save](docs/screenshots/main-menu.webp) | ![Model gallery showing the A84, C65 and H180 tractors alongside their implements](docs/screenshots/model-gallery.webp) |

**Continue** returns to the farm you last played. **Load Game** lists your farms, most recently played first, to resume, rename, back up or delete one. **New Game** always creates a separate save and never overwrites an existing farm. There is no limit on the number of farms. Browser saves share the storage your browser gives the site, usually about 5 MB.

With **Sign in with Google**, you get separate cloud saves with 20 MB in total per account. Each farm can be up to 5 MB. When the 20 MB is used up, delete a farm or shorten scripts to make room. Use the same Google account on another device to continue. To bring an existing guest farm along, select **Cloud saves → Copy** on the main menu, review the scripts and choose **Copy farm**. The browser copy stays separate. **Cloud saves → Sign out** returns you to browser saves. Sound settings, practice progress and challenge records stay on the device.

To move a farm using a file, open **Load Game**, select the farm and choose **Download backup**. On the other browser choose **Load Game → Import backup**. Review the progress and scripts and select **Restore farm** to add it as a new farm. The JSON file can be up to 5 MB. Restoring keeps the scripts in your library and clears their assignments by default. Keep schedules on only for scripts you trust. Nothing runs during import.

Before switching devices, choose **Settings → Quit to main menu** and wait for the menu to appear. If a save fails, keep the tab open and choose **Settings → Download recovery copy** to keep your farm, assignments and drafts. Cloud saves retry on their own while the server is unreachable, and you can also choose **Retry save**. If the slot changed elsewhere or your sign-in expired, download the recovery copy before reloading. You can import the file as a new farm without overwriting newer progress.

Use the arrow keys and Enter to choose an option, or click or tap it. Escape goes back. **Settings** controls sound, in-game music and fullscreen on supported browsers.

### Changelog

[The changelog](https://acreos.hivedale.com/changelog) lives on the landing site. It groups updates by date and puts changes that affect existing scripts first. **Changelog** beside **View source on GitHub** on the main menu opens it in a new tab. A dot beside that link marks updates added since you last followed it. The game remembers this in your browser, and first-time visitors start with everything read.

Entries live in [`entries.ts`](apps/landing/src/changelog/entries.ts). [AGENTS.md](AGENTS.md) explains when to add one.

### Model gallery

Choose **Model Gallery** on the main menu or visit [the gallery](https://play.acreos.hivedale.com/models) without opening a save. Choose **Harvesters** to see all 14 self-propelled variants. Select a preview to inspect it. Drag or use the arrow keys to rotate, scroll or pinch to zoom, and right-drag or use two fingers to pan. Escape closes the viewer.

The gallery discovers `.glb` and `.gltf` files under `apps/game/public/models` at build time. New files appear under **Other**. For a custom label, a bundled scene with multiple machines, or a model generated in code, add an entry in [the catalog](apps/game/src/components/models/catalog.ts).

## Graphics settings

If 3D rendering fails, the game shows a table of numbered rows and columns. Check marks show completed tiles in partly worked rows.

With a farm open, go to **Settings → GPU acceleration** to see what the active WebGL renderer reports. “Likely enabled” means the browser identified a GPU. “Unknown” means the renderer is hidden or unrecognized. The game cannot read the browser’s acceleration switch directly. The renderer name stays local.

Software rendering starts with fewer plants, lower resolution and contact shadows. If playback stays slow, the game reduces detail in steps for the current session. This leaves the editor, controls and simulation rules unchanged. If Settings shows software rendering, check whether your browser offers graphics acceleration, enable it if available and restart the browser.

## Implementation and checks

TanStack Start, React, TypeScript, Tailwind and shadcn/ui provide the game screen. Three.js renders the tractors, farmyard, implements and crops. Grains and corn leave stubble until the next cultivation. Scripts see harvested rows as soil. Settings controls game sound and optional music.

The desktop workspace loads Monaco, with a separate worker for each language service. CodeMirror provides the mobile and fallback editor. Both editors share the game’s context-aware completion rules. A reusable worker loads the runtimes needed by the draft and assigned routines. MicroPython runs Python. Sucrase strips TypeScript annotations and QuickJS runs the resulting JavaScript in WebAssembly. Both runtimes read and update the same private simulation snapshot through a shared planner. Each scheduled routine and machine call gets a fresh scope. A failed daily field plan rolls back its own work and leaves other fields available. The planner reserves shared resources in priority order unless the farm plan calls fields explicitly. Playback coordinates machines, rows, entrances and transactions before saving completed steps.

The editor accepts up to 12,000 characters per runnable script. The planner limits each machine to 300 commands per field in a run and allows 2.2 seconds overall, including any morning routines triggered by that run. Each horizontal move counts as one fifth of a command, including an immediately following work call. Standalone work calls also cost one fifth. Hitting a limit cancels the plan before playback. The multi-morning control plans one day at a time. Imports and system operations are restricted. Only run code you trust.

```sh
pnpm test
pnpm typecheck
pnpm build
pnpm preview
```

The [CI workflow](.github/workflows/ci.yml) runs `pnpm typecheck`, `pnpm test` and `pnpm build` on GitHub Actions for every pull request and every push to `main`. Locally, `CHROME=/path/to/chrome node apps/game/scripts/check-ui.mjs` checks the main menu, debug, practice, challenge, demo, model gallery and landing pages in headless Chrome across desktop, split-pane and mobile widths, including WebGL-off fallback tables and row highlights.

Challenges live in `apps/game/src/game/challenges`. `registry.ts` holds the farms, goals and medal limits, and `scoreRun` in `score.ts` scores planned steps without React or a browser. `apps/game/tests/fixtures/challenge-solutions.mjs` keeps a script for every medal in both languages. If a rule or limit changes, `pnpm test` shows whether each medal is still reachable. `daily.ts` builds the daily challenge and its limits from the UTC date. The tests earn every medal in both languages on the first 120 days. Set `DAYS=2000` to check further ahead. Changing a job in `daily.ts` also changes past days.

Editable scenes for the farm and warehouse previews are in [crop-shop.blend](apps/game/art/crop-shop.blend). The shop loads the rendered WebP files from `apps/game/public/shop`.

Tests compare both runtimes across all examples, exercise mixed-language schedules and play from a new save through both large supply orders. They also cover shift and storage limits, equipment, parallel playback, script failures, legacy saves, seeded farms, farm events, skipped-row recovery and the Gemini adapter with simulated responses. The [harvest demo tests](apps/game/tests/coach-demo.test.mjs) run the saved Gemini fixes and local fixes in both real runtimes and verify the resulting six crates, without a network request.

Each seed's weather, soil, prices and orders are calculated from its text in `apps/game/src/game/seeds.ts` and `apps/game/src/game/seededMarket.ts`. Saves store only the seed, so changing those formulas changes farms in progress. The tests play the first orders on 250 seeds and the full campaign on 20 to check that every sampled farm can be won.

Achievements and their goals live in `apps/game/src/game/achievements.ts`. `packetArt.ts` draws every packet and share card on a canvas, so the copied image is the one on screen. The public page is `apps/game/src/routes/achievements.$id.tsx`. Its preview pictures in `apps/game/public/achievements` are rendered ahead of time. After changing a packet, its title or its text, run `CHROME=/path/to/chrome node art/achievement-cards.mjs` in `apps/game` to render them again.

New Season rules live in `apps/game/src/game/seasons.ts`. `apps/game/tests/seasons.test.mjs` verifies each rule, both language APIs, legacy saves, backups and the full five-rule playthrough. Run `node apps/game/benchmarks/seasons.mjs` to check every single rule and the five-rule combination in both Python and TypeScript.

## Disclosures

- **Starter template.** The project began from the blank TanStack Start template, with shadcn/ui components. It uses no Google AI Studio starter template.
- **Open-source libraries.** TanStack Start, React, Vite, Tailwind CSS, shadcn/ui and Base UI for the app. Three.js for 3D. Monaco, CodeMirror, Lezer and Pyright for the editor. MicroPython, Sucrase and quickjs-emscripten for running scripts. jose, cookie-es and `@react-oauth/google` for sign-in. Lucide and pixelarticons for icons. The full lists are in the [game](apps/game/package.json) and [landing](apps/landing/package.json) manifests.
- **Third-party APIs.** The Gemini API through its REST `generateContent` endpoint, and Sign in with Google through Google Identity Services. Sharing an achievement on X or Facebook opens an ordinary share link.
- **Assets.** The Geist, JetBrains Mono and Jersey 10 fonts come from Fontsource. Field recordings come from BigSoundBank and Freesound under CC0, listed in the [audio credits](apps/game/public/audio/CREDITS.md). The in-game music is synthesized in code. The tractor, implement and farmyard models and the soil textures were made in Blender. The sunset illustration behind the main menu, [`sunset.png`](apps/game/public/menu/sunset.png), was generated with OpenAI's image tool. The game reuses it in other menus and on achievement cards.
- **Development tools.** AI coding tools helped write and review the code, including Gemini 4 Neon and Google Antigravity alongside Codex, Claude Code and Grok Build. Most pull requests name the tools used.

The [hackathon submission notes](docs/submission.md) describe the Gemini integration and include the demo video script.

## License

AcreOS is available under the [MIT license](LICENSE), except for the following third-party material:

- Third-party names, logos and trademarks, such as those of Google, Gemini and Python, belong to their owners. The MIT license grants no rights to them.
- The Geist, JetBrains Mono and Jersey 10 fonts keep the SIL Open Font License 1.1. The other packages installed with `pnpm install` keep their own licenses.
- The field recordings keep their CC0 1.0 dedication. See the [audio credits](apps/game/public/audio/CREDITS.md).
