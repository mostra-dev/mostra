---
title: Security model
description: "What Mostra protects, how, and what it deliberately leaves to the agent and the person: capability links, origins, trusted controls, secrets, the hosted server and the supply chain."
---

Mostra runs code an agent wrote and shows it to people. Its security model is narrow on purpose, and each part of it is enforced in one place and tested by negative tests in CI.

## What Mostra protects, and what it doesn't

**Protected: only the holder of a page's link can use it.** A page's capability URL is the authorization. Anyone without it, including another website open in the same browser, can't read, answer or drive the page.

**Not policed: what a page does.** Mostra adds no content or capability guardrails. A page is the agent's code with the agent's full power, the way a script is; what it does is the responsibility of the agent and whoever runs it. Mostra's job is that only the people the link was given to reach it, and that what they're shown as Mostra's own is real.

## Links and sessions

- **Loopback by default.** Mostra listens on `127.0.0.1` only; anything wider needs an explicit flag and is never remembered.
- **Capability links** carry at least 128 bits of randomness in the URL's fragment, which browsers never send to a server. Mostra stores only their hash. A link is exchanged once for a session bound to its origin, and the token is removed from the address bar.
- **Scopes.** A link can be limited to viewing, drafting, submitting, reviewing, signalling or named actions, can expire, and can be rotated or revoked (a revoked link answers 410). Guessing is rate-limited per page.
- **Every request is checked:** the exact `Host`, the exact `Origin` on every write and stream, CSRF tokens with JSON content types on writes, no permissive CORS, `Cross-Origin-Resource-Policy: same-origin`, `Referrer-Policy: no-referrer`, and reads with no side effects.

## Origins and trusted controls

- **Each page has its own origin**, separate from Mostra's shell, which draws the frame around it. A page's code never runs on the shell's origin.
- **Trusted controls** (Submit, Choose, Approve) are drawn by the shell, outside the page's code. A page can ask for them and name them; it can't draw, fake or click them. That's how the person knows a submission is real.
- **Submissions are immutable**, made from the saved draft on the server, never from what the page claims, and they name the exact version and view the person saw. They're stored before any delivery is attempted, so nothing is lost when an agent or host is away.

## Secrets

Secrets live outside a page's source, in an owner-only store in Mostra's home (`mostra secret set NAME` reads the value from standard input). Server code reads them with `secret()`; they never reach the page, a version, an export, a log, a diagnostic, an event or a screenshot, and Mostra redacts them from all of these.

## Hosted pages

A remote server adds a second boundary between tenants:

- Hosted pages are served from a user-content domain separate from the API domain, each page on an origin of its own, with `Origin-Agent-Cluster` isolation. No credential is ever bound to the user-content domain: sign-in happens only on the API origin.
- **No cookies on hosted origins.** Sessions travel in a header and live in each origin's own storage, so one page can't read, plant or overwrite another's session.
- The hosted shell runs under a strict Content Security Policy with Trusted Types, shows every tenant-supplied string as text only, and can't be framed.
- **The server runs no page code and holds no secrets.** A hosted page's actions run on the owner's computer through the [relay](/remote-servers); no secret ever crosses it.
- **A page gets no powerful browser feature on a hosted shell**: no fullscreen over the shell's frame, and no camera, microphone, location, screen capture or clipboard reading, since a browser keys those permissions on the shell every hosted page shares. A page can't take the keyboard from the shell's own dialogs, and its frame serves nothing when opened in a tab of its own.
- **"Verified" means what the sign-in provider verified**: the sender line shows "signed in with GitHub as @handle", never a check beside a name someone typed.
- **A chat app builds pages only where the machine's owner allowed it.** A computer someone links takes a chat app's pages only after `mostra login <server> --authoring` on it; a machine a server's operator runs builds only pages that run nothing of their own, and checks them in a browser that reaches nothing private.
- **What the server holds is bounded**: drafts, comments, the ledger of each home, unread answers and sign-in attempts each have a documented limit, so one visitor can't fill it or lock others out of a page.

## What leaves your computer

- **Locally, nothing** unless you share a page, and then only through the tool you chose (Tailscale, `cloudflared`, a server you logged in to).
- **Telemetry** comes only from the standalone `mostra` command, is anonymous, is announced on first run, and is off with `mostra telemetry off` or `DO_NOT_TRACK=1`. Embedded use (the SDK, the Rust crate, an MCP server a plugin starts) never sends any. Every event and field is listed on the [telemetry page](/telemetry).

## Supply chain

- Every npm package is published by trusted publishing with provenance, from GitHub-hosted runners, with no long-lived tokens. Each runtime bundle has a GitHub artifact attestation and a SHA-256 its release pins; installs check every file against it.
- The core is OSI-licensed only, checked by a license audit in CI. Engines under non-OSI licenses are never bundled, and a plugin that brings one asks for an explicit acknowledgment before anything of it runs.
- GitHub Actions are pinned by commit, dependencies wait 7 days after release before they're taken, and CodeQL, dependency review and OpenSSF Scorecard run on the repository.

## Reporting a vulnerability

Report it privately through GitHub's [private vulnerability reporting](https://github.com/mostra-dev/mostra/security/advisories/new) or to security@mostradev.com. Every report is acknowledged within 48 hours, and good-faith research is covered by a safe harbor. The repository's [security policy](https://github.com/mostra-dev/mostra/blob/main/SECURITY.md) has the scope and the details.
