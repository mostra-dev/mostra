# @mostra/react

Audience: artifact authors (browser). Runs in: the browser, compiled into every version. May import:
`@mostra/protocol`, `react`, `react-dom`, `react-router` and `react-hook-form` (the last two as
optional peers, only from `./router` and `./form`; tools/package-map.ts).

## Purpose

The client runtime artifact authors import (INTERFACES §2.3): `defineArtifact`; `useField`,
`useSubmit`, `useSubmitControl`, `useSignal`, `useChoice`, `useViewer`, `useArtifact`;
`window.storage` (D53, D112); `openLink`; `@mostra/react/form` (react-hook-form, D52) and
`@mostra/react/router` (`pages/`, D57). It also holds what the builder's generated entry calls
(`mountArtifact`, `mountRoutes`) and `createServerReference`; and, since WP-08, `useAction`,
`useLive` and the transport that makes server references reach a worker (`setServerCallback`);
and, since WP-31 (D168), `useRespondents` and `usePresence` (`src/team-hooks.ts`).

## How it works

- `src/runtime/boot.ts` starts one runtime per page: inside Mostra's shell it connects the bridge
  (`src/shell-bridge.ts`), learns its view from `ui/initialize`'s answer, and starts a live
  `Store`; anywhere else (a static export, the page opened on its own, a page whose build isn't
  its view's version, D115) the store is local and saves nothing to Mostra.
- `src/runtime/store.ts` is the one owner of field state on the page: what the server holds per
  field and revision, optimistic edits, the debounce, the mutation queue, conflicts, refusals,
  registrations and blockers, submissions and their deliveries. Hooks read it through
  `useSyncExternalStore`.
- `src/runtime/journal.ts` writes every edit to IndexedDB before it is sent; `transport.ts` speaks
  the browser protocol (`fields`, `submit`, `signal`, `call`, `runs`, `live`, the event stream with
  its long-poll fallback).
- `src/runtime/server-client.ts` (the store's `server`) owns the page's runs and live sources:
  one record per run and per key however many hooks show it, fed by the stream's ephemeral
  messages and read again after a gap or a reconnect; `src/server-hooks.ts` holds `useAction` and
  `useLive` over it.
- `src/runtime/team.ts` (the store's `team`) owns the page's team traffic (D168): the roster, read
  when the first `useRespondents` mounts and every 20 s while one is mounted, and presence, joined
  only while a `usePresence` is mounted (every 10 s, at most 10 posts a second, a leave on unmount
  and `pagehide`, the gateway's 429 waited out). It shares the pointer and the focused element only
  when a hook asks, and ignores `respondents` and `presence` messages it never asked for; the
  server client ignores every kind but its own, so neither ever misreads the other's.
- An `mcp-app` page (D175 item 6) starts through `src/runtime/mcp-app.ts`, a chunk only such
  pages load: `mcp-host.ts` holds the MCP Apps host connection (taken over from the loader, or
  made itself), `mcp-transport.ts` is the same `Transport` over the app-only tools (`app_events`
  long-polls for the stream), `mcp-theme.ts` sets the host's variables and Mostra's tokens over
  them, and `inline.ts` renders the bar below the page (save state, blockers, Submit and Choose
  through the artifact channel where the view allows it, "Open the full page") and says what the
  frame lacks (MC-03), which the light `inline-sink.ts` lets hooks report without loading it.
- `src/review/` is the page's side of the review overlay, loaded only when the shell first asks or
  words are first selected. `text.ts` holds the page's text, read once per change of it (no
  whitespace, one entry per text node) and shared by every anchor; `anchors.ts` describes and
  finds places in their layers; `agent.ts` tracks the shell's anchors, looking for one again only
  when the text changes and re-reading only boxes on scroll, resize, attributes, loads and resizes
  (#392, D194 item 1). An anchor with no `format`, `context` or `stable` is an older writer's and is
  placed only by its words (D194 item 2).
- **Inline, one origin holds every artifact's page.** A chat host gives each page it shows the same
  origin, so an `mcp-app` page keeps its journal, its lock and its local keys under its artifact's
  own names (`inlinePlaces` in `mcp-app.ts`), never the origin's shared ones, and a link marked
  `personal` runs on its own, never as its person. The height it reports settles for a page sized
  by the viewport (`watchHeight`), which would otherwise grow with every height the frame takes.

## Invariants it owns

- **No saved input is lost (IN-02, IN-04).** An edit is journaled before it is sent, keeps the
  base revision it was made on, and leaves the journal only when the gateway answered it. Blur,
  `visibilitychange`, `pagehide` and every submit flush; a closing page sends with `keepalive`. The
  next page replays what closed tabs left, in order, each with its own mutation ID and view.
- **Nothing is overwritten silently (IN-03).** A field changed elsewhere since the viewer's edit is
  a conflict with both values; only `keepMine` or `takeTheirs` ends it. BroadcastChannel only cuts
  latency; the event stream is the truth.
- **A submission holds what the viewer saw (D110).** Before any submit the store writes the
  defaults of mounted, never-stored viewer fields and flushes; blockers come from the mounted
  fields' `required`, validation and conflicts.
- **The artifact never forges the trusted controls (SH-02).** It asks for them over the bridge
  (`mostra/controls.request`); the shell renders and runs them. Where the view's policy denies the
  artifact channel, `submit()` and `choose()` reject with `MOSTRA_SUBMIT_CHANNEL_DENIED` before any
  request.
- **`defineArtifact` is the identity function.** Mostra reads the manifest statically and never runs
  it (D51), so the function may only type-check and return its argument.
- **Client-only and environment-free (D19 seam 4).** No Node built-ins, no module-level singletons
  that assume a browser global at import time, no import of server code. Size-limit gates the entry.
- **A run happens once (AC-03, D130).** A hook's second call joins its in-flight run, a key joins the
  one run of that key everywhere, and a start the network lost is retried with the same client
  key. A final run state never goes back.
- **Live values only move forward.** A revision older than the one shown never replaces it; a
  producer's error keeps the last good value.
- **A server reference without a transport fails loudly.** It rejects with
  `MOSTRA_TARGET_UNAVAILABLE`; it never resolves with a made-up result.
- **The review layer does nothing at rest (D194 item 1).** No timer: the page's text is read at
  most once per change of it, a miss isn't looked for again until then, and `reviewWork` counts the
  reads, searches and resolves that `test/browser/track.test.tsx` holds to that. A wrong pin is
  worse than none: words that stand in several places take none where their surrounding text
  doesn't agree.
- **A worker-mode frame's session is its service worker's (D70, D158).** Where the shell and the
  frame are two sites (a Cloudflare share, a host's external base), `/_mostra/session` says
  `mode: "worker"`: every request goes through Mostra's service worker, which adds the session's
  header, and each event stream and long poll opens with a fresh single-use ticket
  (`HttpTransport`'s `tickets`); `streams: false` long-polls from the start. Artifact code's own
  service workers are refused there with `MOSTRA_HYGIENE_FRAME_SESSION`
  (`src/runtime/service-worker.ts`, installed before the page's module runs): theirs would take
  pages from Mostra's. Cookie mode is unchanged.
- **A stream that says nothing is a stream that doesn't pass.** Every stream opens with
  `event: ready`; one silent for `STREAM_FIRST_MESSAGE_MS` after opening long-polls instead, on
  the same cursor (a proxy before a host's address may hold streams back).

## Public interface

`src/index.ts`, `src/form.ts` (`./form`) and `src/router.ts` (`./router`); the API report is
`etc/react.api.md`. `createServerReference`, `mountArtifact` and `mountRoutes` are public because
compiled versions import them, but artifact code never calls them.

## Tests to run

`pnpm --filter @mostra/react test` runs two Vitest projects: `unit` (Node: the store against
`test/fake-gateway.ts`, and the types through `expectTypeOf` and `@ts-expect-error`) and `browser`
(headless Chromium through Playwright: every hook, `window.storage` and the form adapter in a real
React DOM). Install the browser once with `pnpm --filter @mostra/react exec playwright install
--only-shell chromium`. The end-to-end suites (`tests/e2e/specs/client.spec.ts`, `controls.spec.ts`,
`versions.spec.ts`, `pages.spec.ts`) run it in three engines through the real gateway and shell, and
`packages/runtime/test/integration/browser-revisions.test.ts` runs frozen builds of earlier releases
against today's gateway. Rebuild after a change: versions link the built `dist/`.

## Gotchas

- Every published version embeds the copy it was built with and never changes, so what this
  package says to the gateway must stay compatible across releases (the browser protocol, VR-10).
  A change the gateway must understand differently is a new browser-protocol revision with its own
  frozen fixture (`node --conditions=@mostra/source packages/runtime/scripts/freeze-browser-revision.ts`).
- Import protocol values (not types) only with care: the diagnostic catalog would land in every
  artifact's bundle. The bridge's schemas are the reason for the size budget.
- The `browser` project needs a browser; the CI `unit` job installs Chromium's headless shell.
