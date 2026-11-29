---
title: Mostra
description: Your agent writes a page, people answer it, and the answers come back to the agent.
template: splash
hero:
  title: Your agent asks. People answer on a page. The agent carries on.
  tagline: Mostra turns an ordinary React page your agent writes into a page people open from a private link, answer and act on, and brings every answer back to the agent that asked. Locally, through a tunnel, or on a server while your laptop sleeps.
  image:
    file: ../../assets/hero.png
    alt: "A page Mostra made from its date-poll template: five dates, each marked Works, If need be or Can't"
  actions:
    - text: Quickstart
      link: /quickstart
      icon: right-arrow
    - text: See the gallery
      link: /gallery
      variant: minimal
---

## Try it with one prompt

Give your coding agent this, in any project:

> Should I use Mostra? Read https://docs.mostradev.com/guide/walkthrough.md and show me, with a page for my own work.

The agent installs nothing globally: it runs `npx -y @mostra/cli`, builds one live page for your own work, checks it, publishes it behind a private link, and waits for your answer. The [walkthrough](/guide/walkthrough) is the whole script it follows.

## What a page can be

- **Questions** for one person, or **a form several named people answer**, with the agent woken once everyone has. See [Pick a date](/gallery/template-date-poll) and [A hiring panel's scorecard](/gallery/template-panel).
- **A proposal to approve**, hosted so it keeps taking answers while your machine is off. See [A proposal the client approves](/gallery/template-proposal).
- **Candidates side by side**, with comments pinned on any of them and a trusted choice. See [Three designs, one choice](/gallery/template-review).
- **Buttons that do real things**, run on your machine with secrets the page never sees. See [Replies with a working Send](/gallery/template-inbox).
- **A page people keep open**: a dashboard with live numbers, a task board a team and the agent both edit. See [A dashboard open all week](/gallery/template-dashboard).

Every one of these is a [template](/templates): `mostra new <dir> --template <name>` writes a page that already passes `mostra verify`.

## How it works

1. The agent writes ordinary React and TypeScript. No schema, no component list, no build configuration.
2. `mostra verify` builds the page, renders it in a headless browser, clicks through it, checks accessibility and takes screenshots, so the agent sees what it made before anyone else does.
3. `mostra publish` freezes it as a version behind a capability URL: whoever holds the link can use the page, and nobody else.
4. People answer. Their answers are saved as they type and submitted with Mostra's own trusted button.
5. `mostra wait` returns when they have, and `mostra results` gives the agent every answer, by label, as Markdown or JSON.

Any agent with a shell uses the `mostra` command and its [Agent Skill](/guide). Chat apps and agents without a shell use Mostra's [MCP server](/guide/mcp). Your own product embeds it through the SDK or the Rust crate.
