---
code: MOSTRA_REMOTE_STATE_ELSEWHERE
severity: error
phase: host
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_REMOTE_STATE_ELSEWHERE

This shared state lives in another home. Severity: error. Phase: host.

## What it means

An artifact's shared state (its fields with `scope: "artifact"`) lives in one home at a time. While the artifact is shared to a Mostra server it lives in the hosted copy: `mostra state`, server code and the hosted pages change it there, and its owner's own local pages can't. When the share stops, the hosted copy hands it back to the owner's home, and from then on the hosted copy takes no shared-state change: a page still open there is told so, and nothing it sends is kept silently.

## How to fix it

While shared, change the state through `mostra state set <artifact> <field> <value>` or the hosted link's page. After `mostra share stop <artifact>`, change it in the owner's home (the same command, or a local link); share the artifact again to carry it back to the server.

## Hint

Change the shared state where it lives now: on the hosted page while the artifact is shared, in its own home after the share stopped.
