---
code: MOSTRA_ARTIFACT_EXISTS
severity: error
phase: runtime
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_ARTIFACT_EXISTS

This home already has an artifact with the bundle's ID. Severity: error. Phase: runtime.

## What it means

A bundle carries its artifact's ID. Running one whose artifact this home already has would add the bundle's version to that artifact, beside its answers, its shared state and the links people hold, and push it wherever the artifact is shared. Mostra adds it only when you say so.

## How to fix it

Run the bundle again with `mostra run <bundle> --into-existing` (`intoExisting: true`) if it is a version of that artifact you trust. A bundle from someone else that claims one of your artifacts' IDs is not that artifact: leave it.

## Hint

If the bundle is a version of that artifact you mean to add, run it again with --into-existing; otherwise this bundle isn't that artifact's.
