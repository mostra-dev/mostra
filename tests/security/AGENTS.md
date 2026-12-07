# @mostra/security

Audience: contributors. Runs in: Node.js, against real `mostra-runtime server` processes and real
owner daemons. Private: never published.

## Purpose

The runtime's access checks as regression tests (MT-08): each test is named for the property it
holds, and fails if that property regresses. The CI `hygiene` job runs it beside the runtime's
hygiene checklist (`pnpm --filter @mostra/security test:hygiene`), on every platform the job runs.

## What it holds

- `tenancy.test.ts`: what one account holds is refused to another through every way in, on the
  binding and through MCP exactly as what doesn't exist; a removed label never serves again.
- `links.test.ts`: a link does no more than its scopes, as no one but its person, on no version
  but those it allows, for no longer than its lifetime, its revocation or its rotation allow.
- `actions.test.ts`: actions kept for named people refuse anonymous viewers; a run asked for twice
  runs once; a paused page runs and takes nothing.
- `server.test.ts`: the binding's tokens, uploads and listings, where files are served from,
  OAuth's state, PKCE and one use of codes and refresh tokens, sign-out's origin, cookie flags,
  and what a malformed request is told.

The browser-level properties (the link's secret in no URL or `Referer`, the hosted frame's
sandbox, permissions and focus) are in `tests/e2e/specs/isolation.spec.ts`.

## How to add a case

1. Name the test for the property it holds, as a sentence ("refuses …", "never …").
2. Reach the server only through its public doors: `world.ts` gives a server, its operator
   module, and two accounts with an owner daemon, a shared page and a binding of their own.
3. Prove it red: plant the violation in the runtime (`packages/runtime/scripts/prove-seeds.ts`,
   `--only MT-08`) and see the test fail, then green once restored.

The suite drives the built runtime (`packages/runtime/dist/bin.js`): build it first
(`pnpm turbo run build --filter=@mostra/runtime`).
