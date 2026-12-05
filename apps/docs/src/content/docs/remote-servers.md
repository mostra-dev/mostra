---
title: Remote servers and the relay
description: How a page stays up and keeps taking answers while the computer that made it sleeps, and where its code and secrets run.
---

A page published on your computer lives there: when the computer sleeps, the page is gone until it wakes. A remote server keeps a copy that people can open and answer at any hour. Mostra's server is open source, the same one Mostra's [hosted service](/hosted) runs (in beta), and you can [run your own](/self-hosting).

## What lives where

| | On your computer (the owner instance) | On the server (a hosted home) |
|---|---|---|
| The page's source | Yes | Never |
| Its versions | Yes | The built page only, checked against the version's digest |
| Secrets | Yes | Never |
| Server code (`"use server"`, `live.ts`) | Runs here | Never runs there |
| What people enter (drafts, submissions, comments, shared state) | A copy, as it arrives | Yes: the server's copy is the one that counts |

## Sharing to a server

```sh
mostra login https://api.mostradev.com    # once per computer: approve the code it prints
mostra share ./plan --cloud               # hosts the latest version and prints its link
```

Your computer opens one outbound connection to the server and keeps it: nothing on your network needs opening. Every later `mostra publish` of a shared page is pushed too, and open pages offer the new version. `mostra status` shows each server you're linked to and whether it's connected.

## Answers while you're away

A submission is durable on the server the moment the person presses Submit, and they see "Your answer was sent." When your computer reconnects, the server delivers every answer it missed, in order, once each. `mostra wait` and `mostra results` work exactly as for a local page.

## The relay: buttons that run code

A button that runs server code (an action) can't run on the server, which holds no code and no secrets. The server relays it to your computer, which runs it with its own secrets and sends the outcome back:

- **Your computer is on:** the action runs at once, as it would locally.
- **Your computer is off:** the action waits on the server, and the page says it's waiting. When your computer is back, waiting actions run once each, in the order they were pressed. The manifest's `hosted.offline` sets how long they may wait (24 hours by default, 7 days at most), or makes them fail at once.
- **The connection drops mid-run:** the action is shown as running until your computer reports how it ended. If it never does within the limit, its outcome is `unknown`, never `failed`, since it may have happened.

So while you're away, the answers still land; buttons that act wait for you. Live values show their last value, marked as from an owner who is offline.

Who may press a relayed action is the page's choice: by default only signed-in people and the people the page names, or anyone with the link with `hosted: { actions: "link" }`. Each link is rate-limited.

## Authoring from a chat app

A chat app's connector (Mostra's remote MCP server at `/mcp` on the server) reaches your computer the same way: creating, writing, verifying and publishing a page run in your computer's workspace through the relay, so the chat app needs no runtime of its own. With no computer of yours connected, those tools answer `MOSTRA_REMOTE_NO_INSTANCE`, while reading answers and waiting keep working.

## Sign-in and links

The server's own sign-in names people; the capability link still decides who can use a page. Hosted pages live on a separate user-content domain, each on its own origin, with no cookies: one page can never read or plant another's session. The [security model](/security) has the details.
