# AcreOS

Drive a 3D tractor with Python in a browser. Each pass changes North Field. Cultivate, plant wheat, advance a day, then harvest and reinvest the proceeds.

## Run locally

Use Node.js 24 and pnpm 10.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000 in a WebGL 2 browser. The simulation, Python interpreter, and local hints work without an API key. A simplified row display is available if 3D rendering fails. Progress, editor contents, and playback preferences live in the current browser.

## First run

Choose a slot, name your farm and select **Start Game**. Selecting an existing farm resumes it. **Settings → Manage save & exit** opens the rename, delete and main menu controls. Each of the three slots keeps its own field, Python code, speed and camera preference.

1. Set playback to 5× or 10×. Run the starter in **farm.py**. Drag the field to rotate or use the map to see every row.
2. Select **Load next script** in the console after each step. Each 40 m row costs $25 to plant and pays $125 at harvest. The first six rows take the balance from $1,250 to $1,850.
3. Open the folder menu for a full season, a three-season function example, a two-row expansion, or an engine upgrade. The API tab lists the commands. Stop retains fully completed passes.

## Visual debugging demo

On a fresh field, open the folder menu, choose **Debug skipped rows**, then run. Python's slice skips rows 2, 4 and 6. The camera switches to the overview. Select **Diagnose with Gemini** and review the suggestion. **Use this script** loads it into the editor. Run it to finish just the untouched rows.

For live advice, copy [.env.example](.env.example) to `.env.local`, set `GEMINI_API_KEY` and restart the server. Override `GEMINI_MODEL` with a multimodal model supporting structured output as needed. For a hosted build, supply those values to the server process. Do not expose the provider key in client code. Add access and usage limits before sharing a key-backed deployment publicly.

Analysis sends the current field image (when WebGL is available), script, question and game report to the server. When configured, the server forwards them to Gemini. With a missing key or unavailable provider, labeled local hints use script and row state only. No suggestion runs automatically.

## Implementation and checks

TanStack Start, React, TypeScript, Tailwind and shadcn/ui provide the game screen. Three.js renders the original A84 GLB, animated tool assemblies and Blender-baked soil. CodeMirror edits Python. A fresh worker runs MicroPython for each script against a private farm snapshot, then the main thread plays the resulting commands. Imports and system operations are restricted. Scripts are limited to 12,000 characters, 300 commands and 2.2 seconds of planning. Only run code you trust.

```sh
pnpm test
pnpm typecheck
pnpm build
pnpm preview
```

Tests run the bundled Python runtime, check farming and upgrade rules, exercise skipped-row recovery and validate the Gemini adapter with a simulated response.
