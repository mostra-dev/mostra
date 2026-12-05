---
code: MOSTRA_ARTIFACT_TEMPLATE_UNKNOWN
severity: error
phase: host
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_ARTIFACT_TEMPLATE_UNKNOWN

Unknown template. Severity: error. Phase: host.

## What it means

The template named isn't one this runtime provides. Without a template, Mostra writes a minimal entry with a generated artifact ID.

## How to fix it

Use one of the templates `mostra docs templates` lists, or leave the template out.

## Hint

Use one of this release's templates (`mostra docs templates` lists them), or create the artifact without one.
