# Mostra's MCP server: the same loop through tools

## Contents

- When to use the tools
- The loop, tool by tool
- Files and directories
- Waiting and results
- Links for people
- Shown inside the chat
- Through a Mostra server in a chat app
- Long-lived pages
- Adding the server to a client

## When to use the tools

Use Mostra's tools when they're in your tool list (`artifact_create`, `artifact_verify` and the rest): a client starts the server for you, so nothing needs installing, and you need no shell. Each step of the loop in [SKILL.md](../SKILL.md) has its tool, and everything the Skill says about pages, fields, design and verify holds unchanged. Read any part of this guide with `docs_search` and a `topic` (`guide`, `guide/answers`, a diagnostic code), or a `query` of a few words.

## The loop, tool by tool

| Step | Command | Tool |
|---|---|---|
| Create | `mostra new <dir>` | `artifact_create` with a `title` (and a `dir`, or one is made for you) |
| Write | your own file tools | `artifact_write` (whole files), `artifact_patch` (exact replacements or a unified diff) |
| Verify | `mostra verify <dir>` | `artifact_verify`; `screenshots: "always"` returns both screenshots as images; `status: "running"` means call it again with the same arguments |
| Publish | `mostra publish <dir>` | `artifact_publish`; its `url` is the default link |
| Hand out the link | `mostra open <dir> --browser` | `artifact_open` |
| Wait | `mostra wait <dir> --until submitted` | `artifact_wait` with `until: "submitted"` |
| Read the answers | `mostra results <dir>` | `artifact_results` (Markdown; `format: "json"` for the full structure) |

A tool that fails returns `isError` with `{ "error": <diagnostic> }`: its `code`, `hint` and `docs` mean what the same code means anywhere in this guide. Fix what the hint says and call again.

The first time the server runs on a computer, it installs Mostra's runtime in the background (a few minutes on a slow connection). A tool called meanwhile answers `MOSTRA_ENV_RUNTIME_INSTALLING` with how far it is: write the page in the meantime (`artifact_write` and `docs_search` already work), then call the tool again.

## Files and directories

`artifact_create` returns the artifact's `dir` and its `artifactId`; pass either to the other tools. A relative `dir` is inside the server's workspace folder, which its instructions name. Paths in `artifact_write` and `artifact_patch` are relative to the artifact's directory (`index.tsx`, `components/chart.tsx`), and a tool only ever changes files inside it. Names are ones every system can hold, so the artifact moves between macOS, Linux and Windows whole: no `<>:"|?*`, no device name such as `CON` or `NUL`, no dot or space at the end, and two names that differ only in case are one file.

When you also have your own file tools on the same computer, use whichever you like for the files: verify and publish read the directory as it is.

`artifact_write` and `artifact_patch` apply all or nothing. When an `old` text appears twice, or a diff's lines don't match the file, nothing is written and `rejected` names each edit or hunk and why; read the file again and send a patch that fits.

## Waiting and results

`artifact_verify` waits about 45 seconds for its verdict. When verify takes longer it returns `status: "running"` with the stage it reached: call it again with the same arguments, which waits for the same run rather than starting another.

`artifact_wait` waits at most 50 seconds per call. When it returns `still_waiting`, nothing is lost: call it again with `after` set to the `cursor` it returned, or do other work and check later. Under `once`, a wait for `submitted` returns at once when the person already submitted. `artifact_results` returns the latest submission; `MOSTRA_SUBMIT_NOT_FOUND` means nobody has submitted yet. A page with the `none` policy never has one: read its shared state with `state_get`, and wait for its signals with `until: "signal:<name>"`, whose event carries the payload the page sent (`event.payload.payload`).

## Links for people

The guide's CLI commands map to tools: `mostra roster add <dir> <ref>` to `artifact_open` with `viewer` (each person it names is expected), `mostra wait <dir> --until submitted:all` to `artifact_wait` with `until: "submitted:all"`, and `mostra results <dir>` to `artifact_results` (one submission per call, by `submission`).

`artifact_open` returns the artifact's default link. A link made without `viewer` is shared by everyone who holds it: they edit one draft and have one `once` submission between them. For several people, call `artifact_open` once per person with `viewer: { ref, name }` and give each their own link (with `{ policy: "once", scope: "per-viewer" }` each submits once). `ttl`, `scopes` and `version` make a new link that expires, allows less, or opens one version, as in [sharing.md](sharing.md). `open: true` also opens the link in a browser on this computer, for the person sitting at it.

A local server's links open on this computer only: to reach someone elsewhere, share the page as [sharing.md](sharing.md) shows. Through a Mostra server (a chat app's connector), links open anywhere: `artifact_publish` and `artifact_open` return the hosted link, `https://` and a server's address ending in `/a/rte_…`.

## Shown inside the chat

Where the chat app shows apps (Claude, ChatGPT, VS Code and others), `artifact_open` also shows the page right in the conversation: the person answers there, and the answers are saved and come back to you exactly as from the full page, since both use the same link and draft. Below the page Mostra adds a bar with the save state, Submit and "Open the full page". A chat app's frame can't do everything a browser tab can: comments on the page, who else is here, frames of other sites and anything loaded from an origin the chat app blocks show on the full page instead, and the page says so. When a page needs those, give the person the link from `artifact_open` too.

Three things to know when a page will be shown inline:
- Inside the chat, a page loads nothing from other sites: put its images and data in the artifact (`public/`, or imported files), which travel with it.
- A plain server call stops after 45 seconds there. Work that takes longer belongs in an action run (`useAction`), which keeps going and reports its progress.
- A link made for one person (`artifact_open` with `viewer`) shows inline as a card with their link to copy, never as their page, which would act as them: hand it to them. The card's "Show the page here" opens the page as you see it.

## Through a Mostra server in a chat app

A chat app's connector builds pages on a computer linked to the person's Mostra server: creating, writing, verifying and publishing run there, in its workspace. That is the person's own computer when they allowed it (`mostra login <server> --authoring` on it), where anything a page brings runs; or a machine the server's operator runs, which builds only pages that run nothing of their own outside a browser. Listing, waiting and reading results work whatever is linked. Answers people send wait on the server while a computer sleeps, and reach it when it's back.

- `MOSTRA_REMOTE_PAGE_RUNS_CODE`: the page has actions, server functions, a `live.ts`, a demo build, a plugin or a package outside the kit, or names a file outside its own directory, and the machine building it takes none of these; the message names what it found. Keep every file the page uses inside its directory, or ask the person to link their own computer with `mostra login <server> --authoring`, or build the page without them: a dashboard can take its values from you with `live_push` instead of a `live.ts`.
- `MOSTRA_REMOTE_AUTHORING_OFF`: a computer is linked but its owner hasn't let chat apps build pages there. Ask the person to run `mostra login <server> --authoring` on it.
- `MOSTRA_REMOTE_NO_INSTANCE`: the computer that holds this page, or the one that would build it, isn't running Mostra. Ask the person to start it (`mostra daemon start`).


## Long-lived pages

`state_get` and `state_patch` read and change the artifact's shared state (fields with `scope: "artifact"`), as `mostra state` does; `live_push` pushes a value to a live source, as `mostra push` does. See [long-lived.md](long-lived.md).

## Adding the server to a client

A client starts the server as `mostra mcp` over stdio, or `npx -y @mostra/cli@0.24.0 mcp` where `mostra` isn't installed. Its configuration names that command, for example:

```json
{ "mcpServers": { "mostra": { "command": "npx", "args": ["-y", "@mostra/cli@0.24.0", "mcp"] } } }
```

For a client that speaks only HTTP, `mostra mcp --http` serves Streamable HTTP on `127.0.0.1` and prints its URL and a token on stderr; every request sends `Authorization: Bearer <token>` (set `MOSTRA_MCP_TOKEN` to choose it). `--workspace <dir>` chooses where new artifacts go.
