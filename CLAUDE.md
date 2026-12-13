# nibepi fork – rules for coding sessions

## Start of every session
Read `memory-bank/` first: `activeContext.md` and `progress.md` always, the other files as the
task needs. The memory bank is this fork's long-term memory.

## Definition of done (every change)
1. `npm test` (`node --test test/*.test.js`) passes; new logic goes into testable helpers
   (`lib/ha.js`) and gets tests. `node --check` on every changed `.js` file.
2. Memory bank updated in the same commit: `activeContext.md` always, `progress.md` when something
   landed or broke, `decisions.md`, `learnings.md`, `productContext.md` (only what the owner stated).
3. `docs/FORK.md` and `CHANGELOG.md` (Keep a Changelog) true to the code.
4. Everything in English. No secrets.

## Pitfalls
- `index.js`, `backend.js`, `nibegw-client.js`, `default.json` use CRLF line endings; keep them.
- `node-red-contrib-nibepi` installs nibepi from a git branch (`package.json` dependency), so a
  fix is live only after that dependency points to the right branch and Node-RED reinstalls.
- Never write to the heat pump in tests; the serial protocol code is not covered by tests.
