---
code: MOSTRA_SMOKE_SLOW_SETTLE
severity: hint
phase: smoke
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_SMOKE_SLOW_SETTLE

The page didn't settle after its interactions. Severity: hint. Phase: smoke.

## What it means

After each control the smoke test uses, verify waits for the page to be still: no change to the page for 200 ms, no request of its own in flight, and no server work it waits on, at most 2 s (5 s while server work is pending). Every interaction of this page reached that limit instead, and the message names what held it: the page kept changing (an animation or a timer that writes to the page), a request stayed open (named by its path), or server work stayed pending. The verdict counts these interactions in `smoke.settleTimeouts`. Nothing is wrong unless the page shouldn't be doing that: a live view rightly keeps changing.

## How to fix it

Nothing, when the page is meant to keep working (a clock, a live chart, a long poll of its own). Otherwise stop the timer or animation once it has done its work, or end the request the message names.

## Hint

Observed only: after every interaction the page was still busy when verify stopped waiting; a page that keeps changing, a request it leaves open, or server work it waits on makes each check wait its longest.
