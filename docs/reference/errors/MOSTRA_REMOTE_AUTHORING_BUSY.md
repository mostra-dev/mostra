---
code: MOSTRA_REMOTE_AUTHORING_BUSY
severity: error
phase: host
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_REMOTE_AUTHORING_BUSY

Building pages is busy right now. Severity: error. Phase: host.

## What it means

The server's operator runs the machines that build chat apps' pages for accounts with no computer of their own. One was starting, or all of them were busy, so the request wasn't run. Retrying is safe: authoring requests are idempotent by their page and inputs.

## How to fix it

Send the same request again after the wait the diagnostic's `retryAfterMs` names (15 seconds when a machine was starting).

## Hint

Try the same request again in a little while; nothing was lost. The server's machines for chat apps' pages are starting or busy.
