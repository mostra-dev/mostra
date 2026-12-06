# @mostra/shell

Audience: runtime bundle. Runs in: browser. May import: @mostra/protocol (tools/package-map.ts).

## Purpose

The shell: the trusted page on the shell origin that hosts an artifact's frame (ARCHITECTURE §5).
It is a Vite-built React app that the runtime's gateway (`packages/runtime/src/gateway`) serves
from `dist/`, found beside the runtime package or through `MOSTRA_SHELL_DIR`.

## Invariants it owns

- **Trusted controls render only here (SH-01, invariant 7).** Anything a person must be able to
  trust (Submit, Choose, the version banner, where a submission stands, the review overlay) is shell
  DOM, never frame DOM. The frame can only ask for it over the bridge (`mostra/controls.request`),
  and the shell renders only what the view's policy allows (D108).
- **The shell judges from its own sources.** Its event stream on its own origin
  (`src/stream.ts`, `/a/<id>/_mostra/v/<rev>/events`) is what the banner, the status and the
  required-field check read; the frame's reports (`mostra/fields`, `mostra/flush`) add labels,
  validation and conflicts, never decide on their own. A trusted Submit posts to the shell origin
  with the shell session's CSRF token, which no artifact code can read (D40, SH-02).
- **A submission is made from what the viewer saw (D110, FAILURE_MODEL §4).** Submit flushes the
  frame, waits for the shell's stream to reach the frame's revision, checks blockers, and posts
  exactly the revision the frame confirmed (`submitRevision` in `src/model.ts`), never a newer one
  only the shell's stream has met. A stream still behind that revision after its wait is read once
  more (`readSnapshot`) before any required answer is judged missing (#194, #85). A page with WP-07's runtime (it names its version in
  `ui/initialize`) must answer the flush, or nothing is submitted; a version built before WP-07
  answers nothing and shows the shell's draft. On `MOSTRA_SUBMIT_REVISION_MOVED` the viewer checks
  the answers, which the frame already shows from its own stream, and submits again: nothing is
  sent that wasn't on screen.
- **What a trusted control says and does holds still under the viewer's click (Claude review
  finding 6).** Submit and Choose are disabled for `ARM_MS` (500 ms) after they appear, after
  their words or target change, and after the page is shown (a popup of the shell opened under a
  second click); while the pointer is over the trusted zone, the frame's requests wait until it
  leaves. An artifact's Submit label may not read as one of the shell's states (`Submitted`,
  `Saved`, …), and a confirmation once asked for stays for the view. Rules in `src/model.ts`
  (`withControlRequest`, `controlsArmed`, `allowedSubmitLabel`), tested there and in
  `tests/e2e/specs/controls.spec.ts`.
- **A comment's pin is drawn only where its place is shown (D190 item 9, #250).** A thread whose
  anchor's `context` (a tab, a `details`, a named part) isn't shown gets no pin; its card says where
  it is (`REVIEW_WORDS.inContext`) and opening it asks the page to show that context first. The
  selection's Comment button keeps its own colours in every state and is centred with `translate`,
  so a press never moves it (#257).
- **The page's journal is said when it isn't on the device (D190 item 13, #222).** `mostra/fields`
  with `journal: "memory"` shows `JOURNAL_WORDS` in the status, until the page reports otherwise.
- **The rail says "Connecting…" until the page's runtime reports** (`mostra/fields`), never a
  "Saved" nobody confirmed; a version built before WP-07 reports nothing, and no save state shows.
- **The frame shows its view's version (D115).** A frame whose build isn't its ticket's version is
  entered again at that version, at most three times in ten seconds.
- **A frame that fails to load is loaded again (D157).** One that loaded without greeting
  (`ui/initialize`) within `GREETING_MS`, or greeted nothing within `LOAD_MS`, is entered again
  with a new ticket, `RELOAD_LIMIT` times with a doubling pause, then `FRAME_WORDS.unreachable`
  shows; `data-frame-reloads` counts the attempts (`gave-up` past the limit). Only a frame that
  never greeted is replaced: its page ran nothing the viewer could lose. So a ticket that arrives
  after the frame greeted or loaded is dropped (the request is aborted and its answer ignored), and
  each ticket request has `RELOAD_TICKET_MS` before it counts as a failed attempt. Every entry of
  the frame (the recovery, D115's re-entry, a version switch) and every greeting go through
  `src/entries.ts`, which drops a ticket asked for before something happened to the frame: never
  call `frameTicket` and `setTicket` around it. `verify` loads a failed frame again once
  (`VERIFY_RELOAD_LIMIT`), and a switch the viewer chooses gets the whole budget again.
- **A frame whose document has no layout is entered again (#152).** On Chromium a cross-origin
  frame whose embedding page loaded again under load came up once with no boxes at all (its root
  0 × 0 in a window with a size), blank and taking no input. The page says so with
  `mostra/ready`'s `painted: false`; the shell enters the frame again, at most `REPAINT_LIMIT`
  times per page (`data-frame-repaints`), and marks itself `ready` only for a page with a layout.
  `client.spec.ts` "without a layout" proves it.
- **A worker-mode frame enters through its bootstrap (D70, D158).** The ticket's `src` is
  `/_mostra/enter#t=…` and `mode: "worker"`: the bootstrap page registers Mostra's service worker,
  says `mostra/frameSession.entered`, then loads the version, so the page's greeting wait starts
  there and the bootstrap has `BOOTSTRAP_MS`. A bootstrap that can't set the session up says
  `mostra/frameSession.failed`: a refused ticket is entered again like any failed load; any other
  reason (service workers blocked, a private window) stops the reloads and shows
  `FRAME_WORDS.frameSession`, never a page that would only fail again.
- **The frame never navigates the viewer's tab (D98 item 7).** It is sandboxed with every token
  but `allow-top-navigation*`, filtered by `sandbox.supports`; it sends the viewer elsewhere with
  `ui/open-link`, which `src/links.ts` opens in a new tab for the `OPEN_LINK_SCHEMES` only. Don't
  add a top-navigation token, and never open a URL in the shell's own tab.
- **A second link never silently replaces a session (D98 item 8).** On
  `MOSTRA_HYGIENE_SESSION_CONFLICT` the page shows both links' access and exchanges with
  `replace: true` only when the viewer chooses the new one.
- **The token leaves the address bar first.** `open()` reads `#t=` and calls
  `history.replaceState` before any request (D97).
- **The bridge talks to one window at one origin, and gives it a budget.** `connectBridge` gets
  the frame's `contentWindow` and the artifact origin from the ticket answer; nothing else is
  accepted (SH-04). The shell spends at most `BRIDGE_SHELL_BUDGET_MS` of each second on the frame's
  messages, after a burst of `BRIDGE_SHELL_BURST_MS` for a page's load, and reads the rest in later seconds, in order, so a page can't freeze the chrome and a
  slow device loses none of a page's messages (D189 item 9).
- **A page can't speak as the shell or take its keyboard (D189 item 9).** `allowedSubmitLabel`
  refuses unseen, private-use and mixed-script characters and the shell's own words after NFKC;
  `pageText` normalizes what a page asks the shell to say, and `FromPage` shows it under "From the
  page". Every trusted dialog holds the keyboard with `holdFocus` (`src/focus.ts`), which makes
  the frames inert and unlaid while it is open; a new dialog uses it.
- **A hosted shell grants its frame no powerful feature (D189 item 8).** `viewer.tsx` gives a
  hosted frame `HOSTED_FRAME_ALLOW` and withholds the sandbox's popup escape and custom-protocol
  navigation, since a browser keys a delegated permission on the apex every tenant shares; local
  frames keep everything.
- **On a hosted shell nothing is a cookie, and the chrome is the shell's (D161, D165, D167).**
  `src/hosted.ts` keeps each route's session secret in the origin's storage (in memory when a
  write fails, keeping the link's fragment and telling the viewer) and sends it as
  `X-Mostra-Shell`; each route gets its own anonymous key, `HMAC-SHA-256` of one browser secret
  that never leaves storage. `src/chrome.tsx` draws the sender line, "Never enter passwords", the
  viewer chip and sign-in (PKCE from a click, bound to the route), the report control, the paused
  notice and the interstitial, every tenant or operator string as text, never as markup. A
  signed-in viewer's "Sign out" (MT-06) saves what the frame holds, puts the route's session back
  on this browser's anonymous viewer for the route (its derived key, never the browser secret; the
  server ends the account's frame sessions with it), then sends the person on to the API origin's
  "Sign out?" page with a `state` it keeps in the tab, so the browser's sign-in there ends too, and
  `/_mostra/signed-out` brings them back to the page (`ViewerPage`'s `signOutPage`,
  `keepSignOut`, `takeSignOut`). The route keeps a flag until the next sign-in finishes, which asks
  the person to name themselves again (`prompt: "consent"`) should the API origin's session stay.
  A hosted shell the browser brings back from its back/forward cache loads again, so it never shows
  a viewer since signed out.
- **Same-origin only.** The gateway serves this page with a `'self'`-only Content-Security-Policy
  and `frame-ancestors 'none'`. Keep the build free of inline scripts and styles and of every
  third-party URL.

## Public interface

None: the package publishes `dist/` for the runtime bundle. `src/main.tsx` is the entry,
`src/shell.tsx` the page up to its session (exchange, the choice between two links, errors),
`src/viewer.tsx` the page around one view (the rail, the trusted zone, the frame and its bridge,
the banner, the "Not carried over" panel), `src/review.tsx` the review overlay (pins, the comment
mode, the panel of threads), `src/model.ts` the view's state built from
the shell's stream, `src/stream.ts` that stream, `src/api.ts` its calls to the gateway (session,
ticket, submit, choose, follow, carry), `src/links.ts` `ui/open-link`, `src/messages.ts` what the
page tells a person when it can't show the artifact, `src/hosted.ts` and `src/chrome.tsx` a hosted
shell's sessions and trusted chrome, and `src/words.ts` every other word the viewer reads (IN-13,
`HOSTED_WORDS`: Mirza reviews them).

## Tests to run

`pnpm --filter @mostra/shell test` (location parsing and messages), then the gateway suites:
`pnpm --filter @mostra/runtime test:integration` and `pnpm --filter @mostra/e2e e2e` (Chromium,
Firefox and WebKit). The trusted controls are proven there: `controls.spec.ts` (forgery by
synthetic clicks, overlays and bridge messages, channel policy, policy `none`, delivery states),
`versions.spec.ts` (banner, follow, orphans, stale views) and `client.spec.ts`. Rebuild the shell
after a change: the gateway serves `dist/`.

## Gotchas

- `<html data-shell>` is `loading`, `framed`, `initialized`, `ready` or `error` (with
  `data-shell-error`); end-to-end suites wait on it instead of sleeping. `data-shell-save`,
  `data-shell-page`, `data-shell-switch` and `data-frame-reentries` report the rest; the receipt,
  banner and panel carry `data-mostra-*` attributes.
- The look is Studio from `@mostra/themes` (D171, UX-01): `src/main.tsx` imports the theme's
  stylesheet before `shell.css`, which holds only the chrome's own layout. A person's light or dark
  lives in `src/appearance.ts` (this origin's storage, never a cookie). The chrome's every state is
  photographed and axe-checked by `tests/e2e/specs/surfaces.spec.ts`; run it after a visual change
  (`MOSTRA_E2E_SCREENS=<dir>` keeps the pictures). WP-20's final pass starts from here. Keep it
  quiet, and never weaken the trusted zone.
- **Where a submission stands is the status beside Submit (D175 item 12).** No receipt covers the
  page: once a submission is in, the status says Submitted, then Pending delivery, Delivered or
  Undeliverable (IN-13), or on a hosted link only that the answer was sent (D165 item 1a), and
  behind it each host's delivery and a stale view's note (`submissionStanding` in `src/model.ts`,
  `StatusIndicator` in `src/chrome.tsx`, `data-mostra-submission`). It goes back to the draft's
  save state once the next round's draft moves on (`epochs`).
- **The review overlay is the shell's (RV-04).** A page answers where a point is and where its
  anchors are; it can move a pin within its own box (a pin is clamped there), never make, hide or
  resolve a thread, and the panel lists threads from the shell's own reads.
- Only the person folds the chrome (`data-mostra-folded`); the artifact can't, and every page
  opens unfolded. Folded, the status and the way back stay.
