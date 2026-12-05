---
code: MOSTRA_TEAM_ROSTER_EMPTY
severity: error
phase: host
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_TEAM_ROSTER_EMPTY

No one is expected yet. Severity: error. Phase: host.

## What it means

`submitted:all` holds once every expected respondent has submitted. This artifact's roster is empty, so nobody is expected and the wait could never end. A person joins the roster when they get a personal link: `mostra roster add`, `artifact_open` with `viewer`, or `share --cloud --respondent`. A link made without a viewer is shared, and adds nobody.

## How to fix it

Add the people you expect answers from (`mostra roster add <artifact> ada --name Ada`, or `artifact_open` with `viewer` once per person), then wait again; or wait for a number of submissions with `submitted:<N>`.

## Hint

Name the people first (a personal link each: mostra roster add, or artifact_open with viewer), or wait for submitted:<N>.
