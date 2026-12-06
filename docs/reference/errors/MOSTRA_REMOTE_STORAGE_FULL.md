---
code: MOSTRA_REMOTE_STORAGE_FULL
severity: error
phase: runtime
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_REMOTE_STORAGE_FULL

This page's server keeps no more for it now. Severity: error. Phase: runtime.

## What it means

A remote server bounds what its viewers' answers may hold (MT-08): the drafts of one hosted page (`bounds.draftBytesPerArtifact`, 256 MiB by default) and everything one hosted home's ledger holds (`bounds.ledgerBytesPerHome`, 2 GiB). Past either, a write that would keep more (a field, a signal, a submission, a run, a comment) is refused with 507 before anything is kept. Nothing already kept is lost, and the page keeps what was typed in its own journal.

## How to fix it

The page's owner removes answers or pages they no longer need, or the server's operator raises the limit the message names (`bounds` in the server's configuration).

## Hint

The page keeps what was typed; ask the page's owner, or the server's operator, to make room (the message names the limit).
