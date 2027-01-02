# AcreOS agent guide

AcreOS is a pnpm workspace. `apps/game` is the game and `apps/landing` is the static landing page. [README.md](README.md) describes how the game works and where each system lives.

Before you finish a change, run `pnpm typecheck` and `pnpm test` from the repository root.

## Changelog

Players read the changelog at `/changelog` on the landing site. Its entries live in [`apps/landing/src/changelog/entries.ts`](apps/landing/src/changelog/entries.ts). The game imports the same file, so both apps need a new build to pick up an entry. Every new entry shows an unread dot on the game's main menu, so add one only when players would want to know.

### When to add an entry

Add an entry in the same change when you:

- Ship a major feature, such as a new game system, game mode, crop, machine, screen or scripting capability.
- Fix a major bug that players could hit, such as a crash, lost progress, a blocked campaign, a script that ran incorrectly or a wrong economy calculation.
- Change anything that can break saved scripts or make them behave differently. This includes removed or renamed API calls, changed rules or costs, and retired equipment.

Skip the changelog for small fixes, visual polish, copy edits, refactors, tests, build tooling, developer tools, docs and landing page changes.

### How to write an entry

Add a new entry at the top of the `changelog` array. Leave published entries alone, because the game tracks what a player has seen by `id`. Editing an old entry shows no unread dot, and renaming its `id` shows it again. Fix typos in place. If you revert a published change, add a new entry that says so.

```ts
{
  id: 'example-irrigation-cost',
  date: '2027-01-15',
  scripts: [
    { text: 'Watering now costs $5 per row. Check `farm.balance` before watering a whole field.' },
  ],
  features: [
    {
      text: 'Irrigation covers every row on a field overnight.',
      link: { label: 'Read the guide', doc: 'README.md#first-delivery' },
    },
  ],
  fixes: [{ text: 'Tractors no longer get stuck when two of them leave the garage together.' }],
},
```

The example above is illustrative. Describe only what you changed.

- Use a unique, descriptive `id` in lowercase kebab-case and today's date as `YYYY-MM-DD`. The page groups entries by date, so add your own entry even when one for today exists.
- Fill in only the lists you need. `scripts` is for changes that affect existing scripts, `features` for new and improved behavior, and `fixes` for bug fixes. The page always shows them in that order.
- In `scripts`, say what changed and what the player should do about it.
- Write one or two plain sentences per item about what the player will notice. Leave out file names, internal terms, pull request numbers and tags such as `[full send]`.
- Wrap code in backticks. The page renders no other Markdown. Give the Python name, and add the TypeScript name when it differs.
- Add a `link` when it helps. Use `to` for a game page listed in `changelogPages`, or `doc` for a path from the repository root, with an optional `#anchor`.
- Keep `summary` for rare, large updates that need an introduction.

Run `pnpm --filter @acreos/landing test` to check the entries.
