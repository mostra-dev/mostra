---
code: MOSTRA_SUBMIT_ONCE_SHARED
severity: warning
phase: host
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_SUBMIT_ONCE_SHARED

One answer closes this page for everyone. Severity: warning. Phase: host.

## What it means

The page takes one answer in total: its submission policy is `once` for the whole artifact, the default when the manifest names no scope. Mostra reports this when a second person can reach the page (the roster gains a second person, a second personal link is minted with `open --new --viewer`, `artifact_open` with `viewer` or `share --respondent`) or when it is shared by a public link. The first person to submit closes the page for everyone else, who then see it already answered. It is a warning: the link works, and nothing was changed.

## How to fix it

For a poll, a form or a questionnaire several people answer, give each person their own answer: `submission: { policy: "once", scope: "per-viewer" }` in the manifest, or `{ policy: "epochs" }` for rounds, then `mostra publish` again; the links already given keep working. For a page meant for one answer in total, write `scope: "per-artifact"`, which says so and ends the warning.

## Hint

For one answer from each person, set submission: { policy: "once", scope: "per-viewer" } (or { policy: "epochs" } for rounds) and publish again; if one answer in total is meant, write scope: "per-artifact".
