# MT-10: the README draft

The draft the maintainer approved as MT-10's starting point (D188). MT-10 makes every command, sample and link true of the release, then replaces `README.md` with it (its links are written from the repository's root) and removes this file.

---

````markdown
<p align="center">
  <img src="docs/assets/mostra-wordmark.svg" alt="Mostra" width="200">
</p>

<p align="center">
  <strong>Give your agent a frontend. Your team clicks, it keeps working.</strong>
</p>

<p align="center">
  <a href="https://github.com/mostra-dev/mostra/actions/workflows/ci.yml"><img alt="CI" src="…"></a>
  <a href="https://www.npmjs.com/package/@mostra/cli"><img alt="npm" src="https://img.shields.io/npm/v/@mostra/cli"></a>
  <a href="LICENSE"><img alt="Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/mostra-dev/mostra"><img alt="OpenSSF Scorecard" src="…"></a>
</p>

Your agent writes an ordinary React page: a few questions, a choice between options, a plan to
approve, a dashboard with buttons that do real things. Mostra checks it in a headless browser,
publishes it behind a private link, and gives each person their own. People answer from any
browser, with no account. Their answers come back to the agent as data, and the agent carries on.

<video src="docs/assets/loop.mp4" poster="docs/assets/loop.png" …></video>
<sub>Recorded on the release build. Nothing in the result was edited.</sub>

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

What the agent does, in four commands:

```sh
npm create mostra@latest launch-signoff      # a page, ready to edit
mostra verify launch-signoff                  # builds it, renders it at three sizes, tries every field
mostra share launch-signoff --cloud --respondent ana,ben,you   # one link each
mostra wait launch-signoff --until submitted:all              # returns when everyone has answered
```

```sh
$ mostra results launch-signoff --all --json
{ "answers": { "cover": "block", "publishOnTuesday": true }, "submission": { "viewer": "ana", … } }
```

The page is ordinary React. A field is one hook:

```tsx
import { useField } from "@mostra/react";

export default function Signoff() {
  const [cover, setCover] = useField("cover", "", { label: "Cover for the launch post" });
  return (
    <fieldset>
      {["sun", "block", "lines"].map((c) => (
        <label key={c}>
          <input type="radio" checked={cover === c} onChange={() => setCover(c)} /> {c}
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
show inline, as an MCP App. [at release: the docs' "Hosts" page link]

## Where it runs

- **Your machine.** Everything runs locally, free, under Apache-2.0. Pages are served on
  127.0.0.1 behind private links; `mostra share --tailnet` or `--public` reaches others through
  your own Tailscale or Cloudflare tunnel.
- **Your server.** The same runtime runs as a remote server you host:
  [self-hosting](docs/…). [at release: the docs' self-host page]
- **Mostra Cloud.** Hosted links on `mostrausercontent.com` that keep working while your laptop is
  closed. Optional: [mostradev.com](https://mostradev.com).

macOS, glibc-based Linux and Windows, on x64 and arm64.

## Documentation

[docs.mostradev.com](https://docs.mostradev.com) [at release: if the docs site is live; else the
repository's docs]: the quickstart, guides for approvals, teams and dashboards, the security model,
and every diagnostic code.

## Security

Links can't be guessed, can be revoked, and can be made for one person. Each page runs in its own
origin, apart from the trusted shell around it. Releases are signed and carry their build
provenance. How it's built, and what's out of scope: the security model [at release: link].
Report a vulnerability privately: [SECURITY.md](SECURITY.md).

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
Questions and ideas: [Discussions](…). [Code of Conduct](CODE_OF_CONDUCT.md) ·
[Governance](GOVERNANCE.md).

*Mostra* is Italian for "exhibition", and for "show!".

## License

Apache-2.0 ([LICENSE](LICENSE), [NOTICE](NOTICE)).
````
