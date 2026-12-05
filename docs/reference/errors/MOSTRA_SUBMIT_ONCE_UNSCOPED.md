---
code: MOSTRA_SUBMIT_ONCE_UNSCOPED
severity: hint
phase: manifest
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_SUBMIT_ONCE_UNSCOPED

One answer in total, by default. Severity: hint. Phase: manifest.

## What it means

The manifest asks for `submission: { policy: "once" }` without a scope, so the page takes one answer in total: the first person to submit closes it for everyone. That is right for a page one person answers; a poll or a form several people answer needs one answer from each. `verify` can't know who will get the link, so it says this as a hint; `publish`, `share` and the commands that mint personal links warn with `MOSTRA_SUBMIT_ONCE_SHARED` once a second person can reach the page.

## How to fix it

Name the scope: `scope: "per-viewer"` for one answer from each person, or `scope: "per-artifact"` for one answer in total.

## Hint

If several people will answer this page, set submission: { policy: "once", scope: "per-viewer" }; if one answer in total is meant, write scope: "per-artifact".
