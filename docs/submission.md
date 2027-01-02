# AcreOS hackathon submission

Material for [Build the future with the Gemini API: New Year Virtual Hackathon](https://cerebralvalley.ai/e/gemini-new-year-hackathon), hosted by Google DeepMind and Cerebral Valley. Submissions close on January 10, 2027 at 11:59 pm Pacific Time.

## Project title and pitch

**Title:** AcreOS

**Pitch:** Program a 3D farm in Python or TypeScript. Gemini debugs your code against the simulation, and the game tests each fix before offering it.

The pitch is 138 characters long. The limit is 150.

## Project description

### The problem

Some of the most frustrating bugs raise no error. The program runs to the end, does the wrong thing and gives you no message to look up. It is hard to trace that result back to the line that caused it, especially while you are learning or when your code coordinates several machines. Getting a corrected script back from an AI tool may not tell you why the original went wrong or whether the replacement works.

### Who it helps

AcreOS is for developers, career changers and hobbyists who want to practice programming and automation. Someone switching into software can start with loops and conditions. An experienced developer can coordinate a fleet in which each machine has its own fuel and working hours while all of them draw on the same storage and budget. The game runs in the browser and is free to play.

### How it works

AcreOS is a 3D farm simulation that you control with Python or TypeScript. Both languages run in the browser. A mistake in your logic shows up in the field. If a loop skips every other row, half the wheat stays standing.

When you ask for help, Gemini reads your script together with a structured report from the simulation. The report describes each row, the machinery, the weather, your stock and what the last run did. Gemini marks the affected rows on the field and the line responsible in the editor. It then asks you to predict what that code does before it explains the answer.

Gemini also proposes a small fix. Before offering it, AcreOS runs the fix in the simulator on a copy of your field and shows the outcome, such as "3 of 6 crates → 6 of 6". If the fix fails that test, Gemini gets the failure and one more attempt. You review the change and decide whether to use it. Nothing runs on your farm until you start it.

The coach works in three settings:

- The debug demo is a single broken harvest script in Python or TypeScript. You can try a live diagnosis there without an account.
- On your own farm, Gemini knows whether a script drives a tractor, drives a harvester or plans work across machines. It reads the saved scripts that yours calls and can put the fix in the file where the fault is.
- In coding practice, 12 exercises cover topics such as loops, sorting, deadlines and coordinating two fields. Gemini knows each goal and is asked to keep the concept the exercise teaches. A fix has to pass the exercise's own check.

The campaign starts with six rows and one wheat order. Ready-made scripts cover the first two buyers. After that, objectives give you a goal and a useful command or two, and you write the script. A full campaign has 20 crops, 14 harvesters, five processing plants, seven fields on three farms and 19 buyers. Six scored challenges and a daily challenge reward shorter, faster and more fuel-efficient solutions.

AcreOS was built during the hackathon. The [development history](../README.md#hackathon-development-history) links to the first commit and pull requests.

## Live app and code

- Live app for judges: https://play.acreos.hivedale.com/debug
- Project website: https://acreos.hivedale.com/
- Source code: https://github.com/mkccl/AcreOS, under the [MIT license](../LICENSE)

### Get a live Gemini diagnosis

You don't need an account. Use a desktop browser with WebGL 2 for the 3D view.

1. Open https://play.acreos.hivedale.com/debug, or choose **Debug with Gemini** on the game's main menu.
2. Choose **Run script**. The combine harvests three of the six rows, and the goal card reads 3/6 crates.
3. Choose **Diagnose with Gemini** on the goal card or in the console.
4. Tick **I confirm that I am at least 18 years old.** and choose **Diagnose with Gemini** in the dialog. The diagnosis starts right away.
5. Check that the answer is labelled **Live Gemini**. Answer the prediction question to read the explanation. Choose the button that names the affected rows, for example **View rows 2, 4, 6**, to see them on the field. **Resume lesson** brings the dialog back.
6. Look for the simulator result, such as "Tested in the simulator: 3 of 6 crates → 6 of 6". Choose **Review fix**, then **Use this script**.
7. Choose **Run script**. The combine harvests the remaining rows and the console shows "Six crates in storage".

To try your own bug, choose **Play again** and **Restart demo**, edit the script, run it and ask again. You can also switch the editor to **TypeScript** for a different bug on a fresh field.

Each browser gets three guest diagnoses a day, 20 seconds apart. All guests together share 60 a day. After that, sign in with Google for more. An answer labelled **Saved Gemini example** replays an earlier Gemini response. The demo shows it when a live diagnosis is cancelled, limited or unavailable.

### Try the coach elsewhere

- **Coding practice.** Open https://play.acreos.hivedale.com/practice, choose **Run script** and then **Diagnose with Gemini** in the console. Sign in with Google and confirm your age once.
- **Your own farm.** Open https://play.acreos.hivedale.com/, choose **New Game**, sign in or choose **Play offline**, name the farm and choose **Start Game**. Open **Example scripts** with the folder icon above the editor, choose **Debug skipped rows**, then **Gemini coach** and **Diagnose with Gemini**. If you ask before running the script, the result compares your script with the fix.
- **Automation demo.** Open https://play.acreos.hivedale.com/demo and choose **Preview delivery**, then **Run all**. This shows a fleet at work and needs no sign-in.

## Gemini API write-up

Word count: 275. The limit is 150 to 300 words.

AcreOS calls the Gemini API at runtime when a player asks for a diagnosis. The server sends a generateContent request to Gemini 4 Hydrogen over REST, with medium thinking and a JSON response schema. The API key stays on the server.

Gemini receives the player's Python or TypeScript script and a structured report from the simulation covering rows, machinery, weather, stock and the last run. On a farm it also gets the script's role, the saved scripts it calls and, when available, an image of the field. In practice, the server adds the exercise goal and constraints. The system instructions list the commands that script may use.

The response holds affected rows, a source line, a prediction question, an explanation and a fix. The server rejects rows and lines outside the submitted data. The browser then runs the fix in the simulator on a copy of the farm. If the fix fails that test, the server sends the failure back to Gemini once. A fix that still fails is not offered.

Live requests require an 18+ confirmation and have daily limits. Guests get three diagnoses a day in the debug demo. Elsewhere, players sign in with Google.

Disclosures: The project started from the blank TanStack Start template with shadcn/ui. Main libraries are React, Vite, Tailwind CSS, Base UI, Three.js, Monaco, CodeMirror, Pyright, MicroPython, Sucrase, quickjs-emscripten and jose. Third-party APIs are the Gemini API and Sign in with Google. Assets include Fontsource fonts, Lucide and pixelarticons icons, CC0 recordings from BigSoundBank and Freesound, and a menu background generated with OpenAI's image tool. AI coding tools, including Gemini 4 Neon and Google Antigravity, helped build the project.

---

The [README](../README.md#how-the-coach-works) explains the coach in more detail and has a fuller list of [disclosures](../README.md#disclosures). The integration lives in [`gemini.server.ts`](../apps/game/src/game/gemini.server.ts), [`geminiTransport.server.ts`](../apps/game/src/game/geminiTransport.server.ts), [`coachPrompt.ts`](../apps/game/src/game/coachPrompt.ts) and [`fixCheck.ts`](../apps/game/src/game/fixCheck.ts).

## Focus area, models and tools

**Suggested focus area:** The future of work. AcreOS helps people build programming and automation skills, and it applies Gemini to a developer task, debugging code that controls several machines and shared resources.

| Use | Model or tool |
| --- | --- |
| Runtime diagnoses | Gemini 4 Hydrogen (`gemini-4-hydrogen`) through the Gemini API |
| Sign-in for cloud saves and live diagnoses | Sign in with Google, Google Identity Services |
| Development and code review | Gemini 4 Neon |
| Development of some features | Google Antigravity |

## Demo video script

The script runs for 105 seconds in English. Every shot is a screen recording of the live app. The app is on screen from the first frame, and a live diagnosis appears at about 0:14.

Gemini words each answer differently, so the narration describes what the coach does and quotes none of its text. Adjust a line or record another take if an answer differs, for example if it marks no rows or fixes the caller on the farm.

### Before recording

- Sign in with Google and complete the age confirmation. **Diagnose with Gemini** then starts immediately, and your email address stays off screen. Each account has 15 diagnoses a day by default, with 20 seconds between them.
- On `/debug`, set the speed beside **Preview** to 5×. The first run then takes about 5 seconds.
- Create a new farm and skip the tutorial. In the menu above the editor, switch from **Global scripts** to **A84–01** to open the **Whole field** job. Change `parking.get(3)` to `parking.get(7)`, choose **Save** and return to the `farm.py` tab.
- Record each diagnosis in one take. If you shorten the wait for Gemini, say so on screen.
- Use only answers labelled **Live Gemini**.

### 1. The bug, 0:00 to 0:09

**On screen.** `/debug` with the Python starter. Choose **Run script** right away. The combine harvests every other row and the goal card stops at 3/6 crates.

**Narration.** "This code runs without a single error, and it still leaves half my wheat in the field."

### 2. Ask Gemini, 0:09 to 0:14

**On screen.** Choose **Diagnose with Gemini**. The dialog shows "Gemini is checking your code and field…".

**Narration.** "This is AcreOS. Gemini reads my code alongside the simulation."

### 3. The diagnosis, 0:14 to 0:24

**On screen.** The answer labelled **Live Gemini**. Hold on the marked line, then choose one of the two answers so the explanation appears.

**Narration.** "It finds the line responsible and asks me to predict what that code does. Only then does it explain."

### 4. See it in the field, 0:24 to 0:30

**On screen.** Choose **View rows 2, 4, 6**. The rows are outlined and the line is highlighted in the editor.

**Narration.** "Here are the rows it skipped, right next to the loop that skipped them."

### 5. A tested fix, 0:30 to 0:44

**On screen.** Choose **Resume lesson**. Point to "Tested in the simulator: 3 of 6 crates → 6 of 6". Choose **Review fix** to show the changed line, then **Use this script**.

**Narration.** "Gemini also suggests a fix. AcreOS has already run it in the simulator on a copy of this field. If a fix fails, Gemini gets one more try. I decide whether to use it."

### 6. Finish the harvest, 0:44 to 0:51

**On screen.** Choose **Run script**. The combine clears the remaining rows and the console shows "Six crates in storage".

**Narration.** "Same field, one line changed. All six crates are in."

### 7. Coding practice, 0:51 to 1:09

**On screen.** `/practice`. Choose **Next exercise** to reach "Water dry corn" and choose **Run script**. Only one row is watered. Choose **Diagnose with Gemini** in the console and hold on "Tested in the simulator: 1/3 dry rows watered → 3/3".

**Narration.** "Developers, career changers and hobbyists can work through twelve exercises like this one. Gemini knows the goal and is told to keep the concept being taught. A fix has to pass the exercise before I can use it."

### 8. A fault in another file, 1:09 to 1:27

**On screen.** The prepared farm. Choose **Run script**. The console reports "Spot 7 has nothing to attach." Choose **Diagnose with Gemini**. Show "In the called script Whole field" and the table of test results. Choose **Review fix** and **Use this script**, which opens the **Whole field** tab.

**Narration.** "On my own farm, scripts call other scripts. Gemini reads those too, along with my machines and where each tool is parked. It traced this failure into the tractor's job, and the fix goes into that file."

### 9. A working fleet, 1:27 to 1:39

**On screen.** `/demo`. Choose **Preview delivery** and **Run all**, then **Open field** to give the farm the full window. Show the machines working on North Field, switch to **East** and cut to the "Demo complete" message.

**Narration.** "Later on, plans in Python and TypeScript run a whole fleet, fill orders and supply processing plants."

### 10. Close, 1:39 to 1:45

**On screen.** The main menu, or the `/debug` page with the address visible.

**Narration.** "AcreOS. Try it in your browser. The code is open source."

## Pre-submission checklist

These steps need the project owner.

### Live Gemini in production

The automated tests use simulated Gemini responses. Check the current coach against the live API before submitting.

- [ ] Run `GEMINI_API_KEY=... node apps/game/benchmarks/gemini-smoke.mjs` with the production model settings. It sends the two `/debug` starters and prints the latency and whether each fix works.
- [ ] On `/debug` in a private window, follow the judge steps above as a guest in Python and in TypeScript. Confirm the **Live Gemini** label and a passing test result.
- [ ] On a farm, signed in, diagnose the **Debug skipped rows** example and a fault inside the **Whole field** job. Confirm that the second answer names the called script and opens it with the fix.
- [ ] In coding practice, signed in, diagnose several exercises, including one that needs `farm.wait()` or `farm.deliver()`, such as exercise 10, Deadlines.
- [ ] Check the `gemini_call` lines in the server log for failures and slow responses. Confirm that any proxy keeps `/api/coach` open for at least 55 seconds.
- [ ] Run `pnpm check:live` after the final deploy.

### Billing and quota

- [ ] Confirm that billing is active on the Google Cloud project behind the production key. The [Gemini API terms](https://ai.google.dev/gemini-api/terms) require paid services when an app serves users in the European Economic Area, Switzerland or the United Kingdom. On a prepay account, keep a positive balance through judging.
- [ ] Compare the project's [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) in Google AI Studio with the app's defaults of 300 calls a day for the site and 15 per account. `ACREOS_GEMINI_SITE_DAILY_LIMIT` and `ACREOS_GEMINI_ACCOUNT_DAILY_LIMIT` change them. The shared limit of 60 guest calls a day is fixed in [`geminiUsage.server.ts`](../apps/game/src/server/geminiUsage.server.ts).
- [ ] Confirm that `ACREOS_GEMINI_GUESTS_ENABLED` is not set to `false` in production. If `GEMINI_MODEL` names another model, update the write-up and the model list.
- [ ] Sign in with a Google account outside the project to confirm that the OAuth consent screen is open to the public.

### Disclosures

- [ ] Confirm where the soundtrack of the website trailer, `apps/landing/public/trailer.mp4`, came from and that you may use it. The repository has no record of its origin. Add it to the disclosures if it needs one.
- [ ] Do the same for the pixel-art dock icons in `apps/game/public/menu/`, such as `shop.png` and `fleet.png`.
- [ ] Add any other Google tools used during development, such as Google AI Studio, and recount the words if you edit the write-up.

### Video and submission

- [ ] Record the demo video and upload it to YouTube, Vimeo or Loom as public or unlisted. Keep it between 60 and 120 seconds, in English or with English subtitles.
- [ ] Open the live app, the repository and the video in a private window.
- [ ] List every team member, up to four, and appoint one representative.
- [ ] Confirm eligibility under the Official Rules on the [event page](https://cerebralvalley.ai/e/gemini-new-year-hackathon). This covers age of majority, excluded territories, the exclusion of Google and Cerebral Valley staff, judges and government employees, employer consent where it applies, and the requirement that the project is original work built during the hackathon.
- [ ] Review the audience eligibility terms noted under [Optional Gemini setup](../README.md#optional-gemini-setup).
- [ ] Submit before the deadline and keep the app and video online through January 18, 2027.
