# AcreOS hackathon submission

Material for [Build the future with the Gemini API: New Year Virtual Hackathon](https://cerebralvalley.ai/e/gemini-new-year-hackathon), hosted by Google DeepMind and Cerebral Valley. Submissions close on January 10, 2027 at 11:59 pm Pacific Time.

## Project title and pitch

**Title:** AcreOS

**Pitch:** An adaptive coding course for adults. Gemini designs your next exercise from your last mistake, and a 3D farm simulator tests it first.

The pitch is 135 characters long. The limit is 150.

## Project description

### The problem

Adults switching into software often learn alone. When they get stuck, an AI assistant usually hands over working code. The exercise is done, but nobody knows whether they learned anything. Fixed courses have the opposite problem. Everyone gets the same next exercise, whatever went wrong.

### Who it helps

AcreOS is for adults changing careers into software who are learning their first programming concepts. It runs in the browser, is free and needs no account. Experienced developers can go on to the open campaign, where scripts coordinate a fleet of machines.

### How it works

The course teaches six concepts in Python or TypeScript: loops, conditions, counters, filters, sorting and while loops. Each exercise is a short job on a 3D field, such as watering only the dry rows.

- **Hidden fields catch shortcuts.** A script that solves the field also runs on hidden fields with the same goal and a different layout. Hard-coded rows pass once and fail there.
- **Help comes in steps.** Gemini offers a question first, then a hint. The full solution is the last resort, and the course records how much help was used.
- **Gemini designs the next exercise.** It reads the learner's code and failed attempts, names the gap and proposes a follow-up with a reference solution.
- **The simulator checks Gemini's work.** The reference solution must pass the new field and its hidden fields. The learner's previous script must fail on it. If a proposal doesn't hold up, Gemini gets the reason and one more try. A built-in designer covers outages, and every exercise says who designed it.
- **Mastery has to be shown.** A concept counts as mastered only when the learner solves it without help. The progress page counts the follow-ups solved that way and exports an anonymous report.

Two learners who struggle differently on the same exercise get different follow-ups. The comparison page shows this side by side.

The same simulator powers a three-bug debug demo, 12 coding practice exercises and an open campaign with 20 crops, 14 harvesters and 19 buyers, where Gemini diagnoses the player's own scripts and tests every fix before offering it.

AcreOS was built during the hackathon. The [development history](../README.md#hackathon-development-history) links to the first commit and pull requests.

## Live app and code

- Live app for judges: https://play.acreos.hivedale.com/learn
- Two learners side by side: https://play.acreos.hivedale.com/learn?demo=compare
- Project website: https://acreos.hivedale.com/
- Source code: https://github.com/mkccl/AcreOS, under the [MIT license](../LICENSE)

### Try the course in two minutes

You don't need an account. Use a desktop browser with WebGL 2 for the 3D view.

1. Open https://play.acreos.hivedale.com/learn. Tick **I am at least 18 years old.** and choose **Use Gemini**.
2. Choose **Conditions** and change `row.index == 0` to `row.index in [0, 2, 3]`.
3. Choose **Run script**. The field passes, the hidden fields fail, and the result reads "It works here, but not everywhere yet".
4. Choose **Practice this on a new field**. Watch Gemini design a follow-up and the simulator test it. The card should read **Designed by Gemini**.
5. Choose **Start this exercise** and solve it with a condition on `row.needs_water`. The result reads "Solved on your own".

For the quickest look, open https://play.acreos.hivedale.com/learn?demo=compare, turn on Gemini the same way and choose **Design both follow-ups**.

Each browser gets 20 Gemini requests a day. A card labelled **Built-in exercise** means the built-in designer was used, and it gives the reason when Gemini was asked.

### Try the rest

- **Debug demo.** Open https://play.acreos.hivedale.com/debug, choose one of the three silent harvest bugs, run the script and choose **Diagnose with Gemini**. Expand **What Gemini inspected** to see the simulation inputs and simulator check. Guests get six diagnoses a day, 8 seconds apart, with no account needed.
- **Coding practice.** Open https://play.acreos.hivedale.com/practice, choose **Run script** and then **Diagnose with Gemini** in the console. The first three exercises share your guest access from the debug demo, and signing in with Google unlocks the rest.
- **Automation demo.** Open https://play.acreos.hivedale.com/demo and choose **Preview delivery**, then **Run all**.
- **Your own farm.** Open https://play.acreos.hivedale.com/ and choose **New Game**.

## Gemini API write-up

Word count: 253. The limit is 150 to 300 words.

AcreOS calls the Gemini API at runtime in its adaptive course. The server sends generateContent requests to Gemini 4 Hydrogen over REST with a JSON response schema. The key stays on the server.

After each exercise, Gemini receives the learner's Python or TypeScript script, up to three failed attempts, the help used and recent history. It names the gap and proposes two follow-up exercises. Each proposal fills in one of twelve templates and includes a reference solution. The server validates the settings. The browser then runs both scripts in the simulator. The reference solution must pass the new field and hidden fields with other layouts, and the learner's previous script must fail. If neither proposal passes, Gemini gets the failures and one retry before a built-in designer takes over.

One further call returns a question, a hint and a solution, revealed in that order. The simulator tests that solution too. On farms, Gemini also diagnoses scripts from simulation reports and field images.

Requests need an 18+ confirmation and have daily limits. Guests need no account.

Disclosures: The project started from the blank TanStack Start template with shadcn/ui. Main libraries are React, Vite, Tailwind CSS, Base UI, Three.js, Monaco, CodeMirror, Pyright, MicroPython, Sucrase, quickjs-emscripten and jose. Third-party APIs are the Gemini API and Sign in with Google. Assets include Fontsource fonts, Lucide and pixelarticons icons, CC0 recordings from BigSoundBank and Freesound, and a menu background generated with OpenAI's image tool. AI coding tools, including Gemini 4 Neon and Google Antigravity, helped build the project.

---

The [README](../README.md#learn-with-an-adaptive-course) explains the course in more detail and has a fuller list of [disclosures](../README.md#disclosures). The integration lives in [`tutor.server.ts`](../apps/game/src/game/learn/tutor.server.ts), [`learn.server.ts`](../apps/game/src/server/learn.server.ts), [`adapt.ts`](../apps/game/src/game/learn/adapt.ts) and [`geminiTransport.server.ts`](../apps/game/src/game/geminiTransport.server.ts).

## Focus area, models and tools

**Suggested focus area:** Science and discovery. The builder guide lists simulations and learning apps there.

| Use | Model or tool |
| --- | --- |
| Exercise design, help and diagnoses | Gemini 4 Hydrogen (`gemini-4-hydrogen`) through the Gemini API |
| Sign-in for cloud saves and live diagnoses | Sign in with Google, Google Identity Services |
| Development and code review | Gemini 4 Neon |
| Development of some features | Google Antigravity |

## Demo video script

The script runs for about 110 seconds in English. Every shot is a screen recording of the live app. The app is on screen from the first frame.

Gemini words each answer differently and may choose another field, so the narration quotes none of its text. Record another take if a card reads **Built-in exercise**.

### Before recording

- Use a fresh browser profile, turn Gemini on and set the speed beside **Preview** to 10×.
- If you shorten a wait for Gemini, say so on screen.
- Fill in the numbers in shot 8 from the benchmark and the learner study, or cut that shot.

### 1. The shortcut, 0:00 to 0:12

**On screen.** The Conditions exercise with `row.index in [0, 2, 3]`. Choose **Run script**. The tractor waters three rows.

**Narration.** "This code works. It also proves nothing, because I just typed in the row numbers."

### 2. Hidden fields, 0:12 to 0:22

**On screen.** The hidden fields fail one by one.

**Narration.** "AcreOS runs the same code on fields I haven't seen. There it falls apart."

### 3. Gemini designs, 0:22 to 0:40

**On screen.** Choose **Practice this on a new field**. Follow the steps on the left, then hold on the card.

**Narration.** "Gemini reads my code, names the gap and designs my next exercise. Before I see it, the simulator checks two things. A real solution passes, and my old code fails."

### 4. Proof of learning, 0:40 to 0:54

**On screen.** Start the follow-up, write the condition and run it. Hold on "Solved on your own".

**Narration.** "This time I write a condition. No hints. That's what counts as mastered here."

### 5. Help in steps, 0:54 to 1:08

**On screen.** Open Counters, run the starter, choose **Get help**, **Ask for a nudge** and **Show a hint**.

**Narration.** "When I'm stuck, Gemini starts with a question. A hint comes second, and the full answer is the last resort."

### 6. Two learners, 1:08 to 1:30

**On screen.** `/learn?demo=compare`. Choose **Design both follow-ups** and show both cards.

**Narration.** "Same exercise, two different mistakes. Each learner gets a different follow-up, and both were tested before they appeared."

### 7. Beyond the course, 1:30 to 1:38

**On screen.** The fleet in `/demo`.

**Narration.** "The same simulator runs a full farm for when you're ready for more."

### 8. Evidence, 1:38 to 1:46

**On screen.** The progress page.

**Narration.** "[N] learners tried it and solved [X] of [Y] follow-ups on their own."

### 9. Close, 1:46 to 1:50

**On screen.** The course start page with the address visible.

**Narration.** "AcreOS. Try it in your browser."

## Pre-submission checklist

These steps need the project owner.

### Live Gemini in production

The automated tests use simulated Gemini responses. Check the course against the live API before submitting.

- [ ] Run `GEMINI_API_KEY=... node apps/game/benchmarks/learn-bench.mjs --json learn-bench.json` and `GEMINI_API_KEY=... node apps/game/benchmarks/gemini-eval.mjs` with the production model settings. Fix the causes of frequent fallbacks and add the acceptance rate and median latency to the write-up.
- [ ] On `/learn` in a private window, follow the judge steps above. Confirm **Designed by Gemini** and **Written by Gemini**.
- [ ] Run the comparison at `/learn?demo=compare` several times and confirm both cards come from Gemini and differ.
- [ ] On `/debug` and `/practice` exercise 1 in a private window, test a guest diagnosis and confirm **Live Gemini** and **What Gemini inspected**.
- [ ] Run the [learner study](learner-study.md) and add its results to the description and the video.
- [ ] Check the `gemini_call` lines in the server log for failures and slow responses. Confirm that any proxy keeps `/api/learn` and `/api/coach` open for at least 55 seconds.
- [ ] Run `pnpm check:live --require-gemini --landing` after the final deploy.

### Billing and quota

- [ ] Confirm that billing is active on the Google Cloud project behind the production key. The [Gemini API terms](https://ai.google.dev/gemini-api/terms) require paid services when an app serves users in the European Economic Area, Switzerland or the United Kingdom. On a prepay account, keep a positive balance through judging.
- [ ] Compare the project's [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) in Google AI Studio with the app's defaults of 300 calls a day for the site, 15 per account on the coach and 40 on the course. Course guests share 200 calls (20 per guest) and coach guests share 200 calls (6 per guest, 8-second cooldown). Override them in production with `ACREOS_GEMINI_SITE_DAILY_LIMIT`, `ACREOS_GEMINI_ACCOUNT_DAILY_LIMIT`, `ACREOS_LEARN_GUESTS_DAILY_LIMIT`, `ACREOS_LEARN_GUEST_DAILY_LIMIT`, `ACREOS_LEARN_ACCOUNT_DAILY_LIMIT`, `ACREOS_GEMINI_GUEST_SITE_DAILY_LIMIT`, `ACREOS_GEMINI_GUEST_DAILY_LIMIT` and `ACREOS_GEMINI_COOLDOWN_SECONDS`.
- [ ] Confirm that `ACREOS_GEMINI_GUESTS_ENABLED` is not set to `false` in production. If `GEMINI_MODEL` names another model, update the write-up and the model list.
- [ ] Sign in with a Google account outside the project to confirm that the OAuth consent screen is open to the public.

### Disclosures

- [ ] Confirm where the 40.0 s stereo AAC soundtrack of `apps/landing/public/trailer.mp4` came from and that you may use it. Container metadata carries no artist or license tag. Add it to the disclosures or replace the audio track with AcreOS's code-synthesized soundtrack before submitting.
- [ ] Confirm the origin of the eight 8-bit RGBA pixel-art dock icons in `apps/game/public/menu/` (`contracts.png`, `crops.png`, `fleet.png`, `production.png`, `programs.png`, `rack.png`, `shop.png`, `stock.png`), which carry no embedded PNG text metadata.
- [ ] Add any other Google tools used during development, such as Google AI Studio, and recount the words if you edit the write-up.

### Video and submission

- [ ] Record the demo video and upload it to YouTube, Vimeo or Loom as public or unlisted. Keep it between 60 and 120 seconds, in English or with English subtitles.
- [ ] Open the live app, the repository and the video in a private window.
- [ ] List every team member, up to four, and appoint one representative.
- [ ] Confirm eligibility under the Official Rules on the [event page](https://cerebralvalley.ai/e/gemini-new-year-hackathon). This covers age of majority, excluded territories, the exclusion of Google and Cerebral Valley staff, judges and government employees, employer consent where it applies, and the requirement that the project is original work built during the hackathon.
- [ ] Ask the organizers on Discord whether a coding course for adults with an 18+ confirmation is acceptable under the [Gemini API terms](https://ai.google.dev/gemini-api/terms). See [Optional Gemini setup](../README.md#optional-gemini-setup).
- [ ] Remove the Google DeepMind and Cerebral Valley logos from the landing page badge, or get permission. The submission guide excludes unauthorized third-party logos.
- [ ] Submit before the deadline and keep the app and video online through January 18, 2027.
