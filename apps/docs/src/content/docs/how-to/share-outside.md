---
title: Share a page with someone outside
description: Get a page to a phone, a colleague or a client, through your tailnet, a public tunnel, a server that keeps it up while you sleep, or as files.
---

A page you publish opens on your own computer only: its link starts with `http://127.0.0.1`. To reach anyone else, pick one of these.

| Way | Who can open it | Command |
|---|---|---|
| Tailnet | People and devices in your Tailscale network, such as your phone | `mostra share ./plan --tailnet` |
| Public tunnel | Anyone with the link, for an hour by default | `mostra share ./plan --public` |
| Hosted | Anyone with the link, even while your computer sleeps | `mostra share ./plan --cloud` |
| Files | Anyone you send the folder or file to; nothing to submit | `mostra export ./plan --as static --out ./plan-page` |

## Your tailnet

`mostra share ./plan --tailnet` serves the page through Tailscale Serve, inside your own tailnet. Each person is their tailnet identity, so results name them. The link lasts until you stop it (`--ttl` sets a limit). The viewer's device runs Tailscale, and your tailnet's access policy allows the two ports the command prints.

## A public tunnel

`mostra share ./plan --public` opens a Cloudflare quick tunnel, with no account needed (`--via funnel` uses Tailscale Funnel instead). The link lasts one hour unless `--ttl` says otherwise, seven days at most. When Mostra restarts, the link moves to a new address as the same person, and the next `mostra share` of the page gives you that person's link. Each public link is a visitor of its own: their answers never mix with anyone else's. To give one person the same identity across links, share with the same `--viewer <name>` each time. The tools it drives, `cloudflared` or `tailscale`, are installed on your computer; when one is missing, the command says how to get it.

## Hosted on a server

A [remote server](/remote-servers) holds the page and everything people enter, so the link works while your computer is off:

```sh
mostra login https://api.mostradev.com    # once: open the address it prints and approve the code
mostra share ./plan --cloud               # prints the hosted link
```

`https://api.mostradev.com` is Mostra's [hosted service](/hosted), which is in beta; any self-hosted server works the same way ([Self-hosting](/self-hosting)). Answers wait on the server and reach `mostra wait` and `mostra results` here when Mostra runs again. Buttons that run server code run on your computer, so they wait for it, in order, once each. Your source and secrets never leave your computer. Every later `mostra publish` of the page goes to the server too.

## One person, one link

Whatever the way, a link without a named person acts as one person: everyone holding it shares one draft. For several people, give each their own link (`mostra open ./plan --new --viewer ada@example.com --no-browser`), or name them all and wait for everyone: [Wait for several people](/how-to/several-people).

## As files

`mostra export ./plan --as static` writes the page as a folder that opens from disk or on any static host (`--as html` makes one file, `--as snapshot` freezes the answers given so far). An export holds the front end only: fields keep their values in the browser that opens it, and the page says what doesn't work there, such as Submit and buttons that run server code. The guide's [sharing reference](/guide/sharing) has every option.

## Before you send it

The link arrives as a message from you. Say who is asking and why, what the page asks of them and how long it takes. Treat the link like a password: whoever holds it can use the page.
