# W3 isolated pointer controller: actual browser evidence
Date: 2026-12-19. Chromium 144.0.7559.96, Playwright Python 1.57.0, headless 1000 x 700. Command: python tests/browser/pointer-check.py. Local loopback navigation was blocked by environment policy (ERR_BLOCKED_BY_ADMINISTRATOR); harness uses an in-memory document instead. No HTTP calls or production data. The tested local source, fixture and harness git blob IDs are respectively f1a04019beb9604280631325a4a763f5d88d51c5, 412bffee08dca3befadaf23234864fd7445a45a3 and d8c9a22b34206c98d5ee899ffef2b397f5fa46e9. The test injects the source by removing only the export keyword and the fixture's import statement.
Actual result:
```
Chromium 144.0.7559.96
PASS activation threshold prevents accidental mutation
PASS mouse move commits once and restores focus
PASS resize handle has distinct intent and focus
PASS Escape cancels active preview and restores focus
PASS invalid drop does not commit
PASS edge autoscroll updates geometry before commit
PASS unmount cleanup cancels pending interaction
7 standalone browser checks passed
```
This is a standalone DOM adapter, not a React or API-connected application journey. No accessibility conformance, virtual timeline rendering benchmark, full keyboard-edit mode, touch editing, lost-capture coverage, backend mutation or A06/A07/A14 acceptance is claimed. Integrate with reviewed W0, actual timeline geometry and application mutation layer; add keyboard, scroll, resizing and focus tests on the complete product. Independent review pending. No deployment or external cost.
