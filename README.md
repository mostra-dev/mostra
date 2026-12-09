<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/themes/marks/wordmark-on-dark.svg">
    <img src="packages/themes/marks/wordmark-colour.svg" alt="Mostra" width="200">
  </picture>
</p>

<p align="center">
  <strong>Your AI agent shows you pages instead of walls of text, and gets your answers back.</strong>
</p>
<p align="center">
  Prototypes to choose from, questions to answer, comments on designs, live dashboards: for you, or for your whole team.
</p>

<p align="center">
  <a href="https://github.com/mostra-dev/mostra/actions/workflows/ci.yml?query=branch%3Amain"><img alt="CI" src="https://github.com/mostra-dev/mostra/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://www.npmjs.com/package/@mostra/cli"><img alt="npm" src="https://img.shields.io/npm/v/@mostra/cli"></a>
  <a href="LICENSE"><img alt="Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/mostra-dev/mostra"><img alt="OpenSSF Scorecard" src="https://api.scorecard.dev/projects/github.com/mostra-dev/mostra/badge"></a>
  <a href="https://glama.ai/mcp/servers/mostra-dev/mostra"><img alt="Glama MCP server" src="https://glama.ai/mcp/servers/mostra-dev/mostra/badges/score.svg"></a>
</p>

When your agent needs you (a choice between two designs, a few answers, a plan to approve), today it
writes a wall of text into a chat that only you can see. With Mostra it builds a page in seconds and
sends you a link instead. A better alternative to text-based communication with agents.

**An example: a feature request.**

1. **You ask your coding agent for a feature.**
2. **It sends you a page:** two clickable prototypes and the three questions it needs answered.
3. **You and your team open the link** (any device, no account), answer, comment right on the
   prototypes, and press Submit. **The agent wakes up knowing everything it needs** and builds it.

<p align="center">
  <img src="docs/assets/readme-answer.webp" alt="An agent is asked to plan a job service as a Mostra page. It drafts the architecture and three dashboard prototypes; Theo comments on the diagram, chooses a prototype and sends his answers, and the agent carries on with them." width="720">
</p>
<p align="center"><sub>Recorded on the release build. Nothing in the result was edited.</sub></p>

Works with Claude Code, Codex, Cursor, OpenCode and any agent that can run commands, and in ChatGPT
and Claude as a connector. Open source (Apache-2.0).

<sub>How it works, for developers: the page is ordinary React. Mostra checks it in a headless browser,
publishes it behind a private link, and gives each person their own. Answers come back to the agent
as typed data; it can wait until everyone has answered. Details under [`await` a human](#await-a-human).</sub>

## Try it

Paste this to your agent (Claude Code, Codex, Cursor, or any agent that can run commands):

> Read https://mostradev.com/use, set up Mostra, and show me what it can do.

That page tells your agent how to install Mostra where it runs, then shows you a short demo built
around your own work.

To install it yourself, with Claude Code:

```sh
claude plugin marketplace add mostra-dev/mostra-plugin
claude plugin install mostra@mostra
```

Any agent that reads Agent Skills (Codex, OpenCode, Gemini CLI and others):

```sh
npx skills add mostra-dev/mostra-plugin
```

Every harness, and the MCP server for chat apps: [the plugin's install table](https://github.com/mostra-dev/mostra-plugin#install).

## `await` a human

What the agent does:

```sh
npm create mostra@latest launch-signoff          # a page, ready to edit
mostra verify launch-signoff                     # builds it, renders it on a desktop and a phone, tries every control
mostra publish launch-signoff                    # a version people can open
mostra login https://api.mostradev.com           # once: links that work while your laptop sleeps
mostra share launch-signoff --cloud --respondent ana,ben,you   # one link each
mostra wait launch-signoff --until submitted:all                # returns when everyone has answered
```

```sh
$ mostra results launch-signoff --all --format json
[
  { "submission": { "viewer": { "ref": "ana" } }, "answers": { "cover": "block" } },
  { "submission": { "viewer": { "ref": "ben" } }, "answers": { "cover": "sun" } },
  { "submission": { "viewer": { "ref": "you" } }, "answers": { "cover": "block" } }
]
```

(Trimmed: each result also names the version, the view, the time and the field labels.)

The page is ordinary React. A field is one hook:

```tsx
import { defineArtifact, useField } from "@mostra/react";

export const artifact = defineArtifact({
  title: "Launch sign-off",
  submission: { policy: "once", scope: "per-viewer" }, // one answer from each person
});

export default function Signoff() {
  const [cover, setCover] = useField("cover", "", { label: "Cover for the launch post" });
  return (
    <fieldset>
      <legend>Cover for the launch post</legend>
      {["sun", "block", "lines"].map((c) => (
        <label key={c}>
          <input type="radio" name="cover" checked={cover === c} onChange={() => setCover(c)} /> {c}
        </label>
      ))}
    </fieldset>
  );
}
```

## What a page can do

- **Answers that survive.** Drafts save as people type, even offline. A submission is stored
  before anyone is told, so a closed tab or a host outage loses nothing. Each answer records the
  version it was given on.
- **Many people, one page.** Each person gets their own link and their own draft. The agent can
  wait for one answer, for five, or for everyone it asked.
- **Buttons that do things.** A button runs a server function your agent wrote, once per press,
  with its secrets kept on the server.
- **Live data.** Charts and tables that update while people look.
- **Verified before anyone sees it.** `mostra verify` is made for agents that can't see: it
  builds the page, renders it headlessly and returns one verdict with stable diagnostic codes.
- **Anything React can render.** Ready-made kit components for questions, layouts, charts, maps,
  code and diagrams, and anything else from npm. An agent can already build a deck or a motion
  piece itself; this release doesn't ship ready-made ones.

## How answers come back

However your agent runs, it hears the same way: the `mostra` CLI, a local MCP server, the
TypeScript SDK or the Rust crate, all on one versioned protocol. In ChatGPT and Claude the page can
show inline, as an MCP App: [Mostra in chat apps](https://docs.mostradev.com/guide/mcp).

Mostra's MCP server is also listed on [Glama](https://glama.ai/mcp/servers/mostra-dev/mostra), with
its tools, what each one does and its quality score.

## Where it runs

- **Your machine.** Everything runs locally, free, under Apache-2.0. Pages are served on
  127.0.0.1 behind private links; `mostra share <page> --tailnet` or `--public` reaches others
  through your own Tailscale or Cloudflare tunnel.
- **Your server.** The same runtime runs as a remote server you host:
  [self-hosting](https://docs.mostradev.com/self-hosting).
- **Mostra Cloud.** Hosted links on `mostrausercontent.com` that keep working while your laptop is
  closed. Optional: [mostradev.com](https://mostradev.com).

macOS, glibc-based Linux and Windows, on x64 and arm64.

## Documentation

[docs.mostradev.com](https://docs.mostradev.com): the [quickstart](https://docs.mostradev.com/quickstart),
guides for [approvals](https://docs.mostradev.com/how-to/approval),
[several people](https://docs.mostradev.com/how-to/several-people) and
[dashboards](https://docs.mostradev.com/how-to/dashboard), the
[security model](https://docs.mostradev.com/security), and
[every diagnostic code](https://docs.mostradev.com/errors).

## Security

Links can't be guessed, can be revoked, and can be made for one person. Each page runs in its own
origin, apart from the trusted shell around it. Releases are signed and carry their build
provenance: [how to check one](SECURITY.md#verifying-a-release). How it's built, and what's out of
scope: [the security model](https://docs.mostradev.com/security). Report a vulnerability
privately: [SECURITY.md](SECURITY.md).

## The repository

```text
packages/   the npm packages: cli, react, server, sdk, runtime, shell, verify, worker, kit, …
crates/     the Rust crate
docs/       the design (decisions, architecture, interfaces), progress evidence, playbooks
skills/     the Agent Skill the plugin carries
tests/      cross-package end-to-end suites
```

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) (Conventional Commits with a DCO sign-off).
Agents working on the repository read [AGENTS.md](AGENTS.md). The design starts at
[docs/design/README.md](docs/design/README.md).

## Who makes it

Made by [Mostra](https://mostradev.com/#about).
Questions and ideas: [issues](https://github.com/mostra-dev/mostra/issues). [Code of Conduct](CODE_OF_CONDUCT.md) ·
[Governance](GOVERNANCE.md).

*Mostra* is Italian for "exhibition", and for "show!".

## License

Apache-2.0 ([LICENSE](LICENSE), [NOTICE](NOTICE)).
