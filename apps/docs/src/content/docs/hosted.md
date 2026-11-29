---
title: Mostra's hosted service (beta)
description: The remote server Mostra runs for you, so pages stay up while your computer sleeps and chat apps can reach Mostra. In beta.
---

:::note[Beta]
The hosted service is in beta: it is free to use while it is, and this label comes off when its paid plans are generally available.
:::

Mostra runs the open [remote server](/remote-servers) for you, so you don't have to. It gives you two things:

- **Hosted pages.** `mostra share <dir> --cloud` puts a page on the service, and its link keeps working and taking answers while your computer sleeps. Answers reach your agent when your computer is back.
- **A connector for chat apps.** `https://api.mostradev.com/mcp` is Mostra's remote MCP server, with the same tools as the local one, for Claude, ChatGPT and any MCP client that speaks Streamable HTTP with OAuth. It builds and checks pages on your own computer through the relay.

## Getting started

```sh
mostra login https://api.mostradev.com    # once per computer: open the address it prints and approve the code
mostra share ./plan --cloud               # host a page; prints its link
```

For a chat app, add `https://api.mostradev.com/mcp` as a custom connector and sign in. Keep Mostra running on the computer you linked: that's where your pages are built and where their buttons run.

## What the service holds

Only what a hosted page needs: the built page, its version's manifest, and what people enter on it. Your page's source, its secrets and its server code stay on your computer. Hosted pages are served from a separate user-content domain, `mostrausercontent.com`, each on an origin of its own; sign-in happens only on `api.mostradev.com`. The [security model](/security) has the details, and the privacy policy is at [mostradev.com/privacy](https://mostradev.com/privacy).

## What people see

A hosted page carries a line saying who sent it, a reminder never to enter passwords, a way to report it, and a small "Mostra · Make pages like this" mark. After they submit, people see "Your answer was sent." Link previews are generic, and hosted pages aren't indexed by search engines.

## Your own server instead

The service runs the same open-source server you can run yourself, behind any TLS front: [Self-hosting](/self-hosting). Your agent and the CLI work the same with either; only the address you log in to changes.
