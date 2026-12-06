---
code: MOSTRA_REMOTE_PAGE_RUNS_CODE
severity: error
phase: compile
---

<!-- Generated from packages/protocol/src/diagnostics/codes by `node tools/docs/diagnostics.ts write`. Edit the area file, not this page. -->

# MOSTRA_REMOTE_PAGE_RUNS_CODE

This page runs its own code, which needs the person's own machine. Severity: error. Phase: compile.

## What it means

A chat app asked a machine the server's operator runs to build a page that brings code of its own to run outside the browser: server functions or actions, a live source (`live.ts`), a demo's build, a terminal, a plugin, or a Tailwind `@plugin` or `@config`. Such a machine builds and hosts pages that run nothing of their own outside the browser, so pages from many people never run on it side by side. Pages that run their own code are built and run on the person's own computer, linked to the server.

## How to fix it

Leave the code out: answers, polls, forms, reviews and tables need none, and a dashboard can show values the agent sends with `live_push`. To keep the code, the person runs `mostra login <server> --authoring` on their own computer and ticks the box that makes it their machine for chat apps; the agent then creates the page again, and it is built there.

## Hint

Build this page without its own code (a dashboard can take its values from you with live_push instead of a live.ts), or ask the person to link their own computer with mostra login <server> --authoring and create the page again there.
