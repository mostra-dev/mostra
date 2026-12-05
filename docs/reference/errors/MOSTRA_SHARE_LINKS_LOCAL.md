---
code: MOSTRA_SHARE_LINKS_LOCAL
severity: warning
phase: host
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_SHARE_LINKS_LOCAL

Links that open only on this computer. Severity: warning. Phase: host.

## What it means

A link Mostra mints for this home (`publish`, `roster add`, `open --new`) is on this computer's own address (`127.0.0.1`), so it opens only in a browser on this computer. Sent to someone else, it opens nothing. A link also answers only while Mostra runs here: without a login service, Mostra's background process stops after 30 idle minutes, and its links refuse connections until a `mostra` command starts it again.

## How to fix it

For people on other computers, share the page, which gives links they can open: `mostra share <artifact> --cloud --respondent ada,ben` (each person's own link on a Mostra server), or `--tailnet` or `--public` for a tunnel. To keep this computer's links answering, run `mostra daemon install`, which keeps Mostra running as a login service.

## Hint

To reach people elsewhere, share the page first (mostra share <artifact> --cloud --respondent <ref>, or --tailnet or --public); to keep these links working, run mostra daemon install.
