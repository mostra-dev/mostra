---
code: MOSTRA_REMOTE_AUTHORING_OFF
severity: error
phase: host
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_REMOTE_AUTHORING_OFF

This machine doesn't build chat apps' pages. Severity: error. Phase: host.

## What it means

A chat app asked to create, verify or publish a page. That builds the page and runs its code on the account's default machine, and that machine hasn't allowed it. A machine builds chat apps' pages only after someone at it runs `mostra login <server> --authoring`; the server can never turn this on. Reading tools (list, wait, results, state, docs, open) keep working.

## How to fix it

On the machine that should build chat apps' pages, run `mostra login <server> --authoring` and, when you approve it, tick the box that makes it your machine for chat apps. Chat apps you've allowed can then run code on that machine.

## Hint

To let chat apps build pages on the machine linked to this account, run mostra login <server> --authoring on that machine.
