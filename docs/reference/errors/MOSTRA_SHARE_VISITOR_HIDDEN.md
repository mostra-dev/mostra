---
code: MOSTRA_SHARE_VISITOR_HIDDEN
severity: warning
phase: host
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_SHARE_VISITOR_HIDDEN

An earlier link's person is out of sight. Severity: warning. Phase: host.

## What it means

Each public link that names no person (`--viewer`) is a person of its own, whose comments and unsent answers belong to that link's identity. A new link without `--viewer` is a new person, who sees none of them. Mostra reports this when an earlier public link of the page has ended (it was stopped, it expired, or it couldn't be continued) and its person has comments or unsent answers: nothing is lost, but whoever opens the new link won't see them.

## How to fix it

To give that person their comments and answers back, share the page again with the reference the warning names: `mostra share <page> --public --viewer link:tok_…`. To give one person one identity across links from the start, share with `--viewer <name>` each time.

## Hint

To give that person a link that keeps their comments and unsent answers, share again with --viewer and the reference this warning names.
