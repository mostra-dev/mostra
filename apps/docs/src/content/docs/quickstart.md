---
title: Quickstart
description: Three ways in, then your first page from a template, answered and read back.
---

Mostra runs on macOS, Linux and Windows (x64 and arm64). It brings its own runtime: the first command downloads it, checks it against the hashes its release pins, and keeps it in a cache. Nothing is installed globally, and no shell profile is edited.

## Pick a way in

**An agent with a shell** (Claude Code, Codex, Copilot CLI, Gemini CLI, Cursor, any terminal agent). Install Mostra's plugin, which carries the [Agent Skill](/guide) and starts Mostra's MCP server:

| Agent | Install |
|---|---|
| Claude Code | `claude plugin marketplace add mostra-dev/mostra-plugin`, then `claude plugin install mostra@mostra` |
| Codex, and the ChatGPT desktop app | `codex plugin marketplace add mostra-dev/mostra-plugin`, then install **Mostra** from the Plugins directory |
| GitHub Copilot CLI | `copilot plugin marketplace add mostra-dev/mostra-plugin`, then `copilot plugin install mostra@mostra` |
| Gemini CLI | `gemini extensions install https://github.com/mostra-dev/mostra-plugin` |
| Any agent that reads Agent Skills | `npx skills add mostra-dev/mostra` |

Without a plugin, an agent can still run every command as `npx -y @mostra/cli <command>`, and read the guide with `npx -y @mostra/cli docs guide`.

**An MCP client** (an IDE, a desktop app, your own agent). Add Mostra's MCP server, which gives the same steps as tools (`artifact_create`, `artifact_verify` and the rest):

```json
{ "mcpServers": { "mostra": { "command": "npx", "args": ["-y", "@mostra/cli", "mcp"] } } }
```

**A chat app** (Claude, ChatGPT). Add Mostra's hosted MCP server, `https://api.mostradev.com/mcp`, as a custom connector, and sign in. Building and checking pages run on your own computer through it, so that computer needs Mostra running and linked: see [Remote servers and the relay](/remote-servers). The hosted service is [in beta](/hosted).

## Your first page

Ask your agent for a page, or run the steps yourself:

```sh
npx -y @mostra/cli new ./offsite --template date-poll --title "Team offsite: pick a date"
npx -y @mostra/cli verify ./offsite --screenshots always
npx -y @mostra/cli publish ./offsite
npx -y @mostra/cli open ./offsite --browser
```

1. `new` writes a page from a [template](/templates), with an `AGENTS.md` that tells the next agent how to change it. Leave out `--template` for a blank page.
2. `verify` builds the page, renders it in a headless browser, clicks through it, checks its accessibility and prints two screenshots. It reports `pass` or the exact problems, each with a [code](/errors) and a fix.
3. `publish` freezes it as a version and prints its private link. Whoever holds the link can use the page.
4. `open` opens the link here. For a phone or someone else, see [Share a page with someone outside](/how-to/share-outside).

Answer it, press the Submit button Mostra draws under the page, then read what came back:

```sh
npx -y @mostra/cli wait ./offsite --until submitted --timeout 10m
npx -y @mostra/cli results ./offsite
```

`wait` exits 0 once there's a submission, and 5 when time runs out with nothing lost. `results` prints every answer by its label, as Markdown, or as JSON with `--format json`.

## Next

- [Add a human approval step to an agent](/how-to/approval)
- [Wait for several people](/how-to/several-people)
- [A dashboard that updates itself](/how-to/dashboard)
- The [guide](/guide) your agent reads, and the [CLI reference](/cli)

**Building Mostra into your own product?** It embeds through the SDK or the Rust crate, and its open-source server runs on your own domain ([Self-hosting](/self-hosting)). To talk it through: [Talk to us, 20 minutes](https://cal.com/mirza-bicer).
