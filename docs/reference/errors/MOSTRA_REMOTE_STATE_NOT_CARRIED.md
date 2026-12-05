---
code: MOSTRA_REMOTE_STATE_NOT_CARRIED
severity: error
phase: host
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_REMOTE_STATE_NOT_CARRIED

The shared state couldn't be carried to the server. Severity: error. Phase: host.

## What it means

`mostra share <artifact> --cloud` takes the artifact's shared state (its fields with `scope: "artifact"` and their revision) to the hosted copy, so every viewer and `mostra state get` see the same values before and after. When that can't happen, the share is refused and nothing changes: no empty copy starts, and the values in this home stay as they are. It happens when the server is older than this release and can't take the state, or when the hosted copy already holds newer shared state than this home, which it never handed back (a home restored from an older backup, for example).

## How to fix it

Update the Mostra server, then share again. To keep the hosted copy's own state instead of this home's, share with `mostra share <artifact> --cloud --keep-hosted-state`; the hosted copy's state then comes back here when the share stops, in place of this home's.

## Hint

Read the message: update the server, or share with --keep-hosted-state to keep what the hosted copy already holds.
