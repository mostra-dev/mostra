# The mostra CLI

<!-- Generated from the command definitions in packages/cli/src/commands/. Don't edit; run `pnpm fix`. -->

Every command takes `--json`, which prints one envelope on stdout: `{ "ok": true, "result", "instance", "warnings" }` or `{ "ok": false, "error", "warnings" }`. Streaming commands print one envelope per line, the last one carrying `result` or `error`. Logs and progress go to stderr. Without a terminal, or with `--json`, no command asks a question.

Commands: `add`, `daemon`, `demo`, `dev`, `docs`, `doctor`, `export`, `gc`, `host`, `list`, `login`, `logout`, `mcp`, `new`, `open`, `pause`, `plugin`, `publish`, `push`, `results`, `resume`, `review`, `roster`, `run`, `secret`, `share`, `state`, `status`, `telemetry`, `theme`, `verify`, `wait`.

## mostra new

```text
Create an artifact in an empty directory, with a generated ID, or from a template.

Usage:
  mostra new <dir> [flags]

Before you run it:
  A page several people answer takes one answer from each with submission: { policy: "once", scope: "per-viewer" } in its defineArtifact, or rounds with { policy: "epochs" }; under once for the whole page, the first answer closes it for everyone.
  Build from the kit's parts (@mostra/kit/questionnaire, @mostra/kit/layout, @/components/ui/button), which follow the page's theme (mostra theme list); date-poll and panel are templates for several people.

Arguments:
  <dir>                        The directory to create it in; it must be empty or not exist.

Flags:
  --title <text>               The artifact's title. Default: the directory's name, or the template's own.
  --template <name>            Start from a template that passes verify as it is: date-poll, panel, proposal, questionnaire, review, inbox, dashboard, tasks, demo, custom (mostra docs templates says what each is for).
  --request-id <id>            Make a retry return the first attempt's result.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ArtifactCreateResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra new ./offsite --template date-poll --title 'Team offsite: pick a date'
```

## mostra dev

```text
Preview an artifact's unpublished source with hot reload, until Ctrl-C; viewers never see it.

Usage:
  mostra dev <path> [flags]

Arguments:
  <path>                       The artifact's source: a file, a directory, or its ID.

Flags:
  --port <port>                The preview's port on 127.0.0.1; default one the system picks.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --help                       Show this command's help; with --json, its definition.

Output: DevStartResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)

Example:
  mostra dev ./sidebar-review
```

## mostra verify

```text
Build, render and check an artifact's source; one verdict, nothing published.

Usage:
  mostra verify <path> [flags]

Before you run it:
  Publish only a page whose verify passes: mostra publish is gated by the same verdict.

Arguments:
  <path>                       The artifact's source: a file, a directory, or its ID.

Flags:
  --screenshots <when>         Which screenshots the verdict marks as worth looking at. (on-failure, always, never) Default: on-failure.
  --theme <theme,…>            Build the page in this theme stack for this verify only, in place of the manifest's kit.theme (mostra theme list).
  --fix                        Apply the fixes verify finds to the artifact's files, then verify again; `fixed` lists the files changed.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: VerifyVerdict (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra verify ./sidebar-review
```

## mostra publish

```text
Publish an artifact's source as a new immutable version, gated by verify, and print its link.

Usage:
  mostra publish <path> [flags]

Before you run it:
  A page several people answer takes one answer from each with submission: { policy: "once", scope: "per-viewer" } in its defineArtifact, or rounds with { policy: "epochs" }; under once for the whole page, the first answer closes it for everyone.
  Name each person with mostra roster add, which gives each their own link; mostra wait --until submitted:all then waits for all of them. Links on 127.0.0.1 open only on this computer: mostra share --cloud --respondent reaches people elsewhere.

Arguments:
  <path>                       The artifact's source: a file, a directory, or its ID.

Flags:
  --force                      Publish despite verify's errors and record their codes; never what didn't build.
  --policy <policy>            The submission policy to use, instead of the manifest's. (once, once-per-viewer, epochs, none)
  --request-id <id>            Make a retry return the first attempt's receipt.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: PublishReceipt (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)
  6  conflict (already submitted, a compare-and-set mismatch, a reused request ID)

Example:
  mostra publish ./sidebar-review
```

## mostra open

```text
Print an artifact's capability link and open it in a browser; or mint, rotate or revoke a link.

Usage:
  mostra open <artifact> [flags]

Arguments:
  <artifact>                   The artifact: its source path or its ID.

Flags:
  --new                        Mint a separate link instead of the artifact's default one.
  --version <n|id>             A new link that opens only this version.
  --scope <a,b>                A new link's scopes: view, draft, submit, review, signal, action:*. Default: all.
  --ttl <d>                    A new link that expires after this long, such as 24h.
  --viewer <ref>               A new link that acts for this person, by your own stable key for them.
  --viewer-name <name>         The display name of --viewer.
  --rotate <tokenId>           Replace this link with a new one; the old one stops working.
  --revoke <tokenId>           Stop this link from working.
  --browser                    Open a browser even without a terminal.
  --no-browser                 Only print the link.
  --request-id <id>            Make a retried --new return the same link.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: CapabilityLink (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra open ./sidebar-review
```

## mostra share

```text
Open an artifact to people beyond this machine: inside your tailnet, publicly with a link that expires, or hosted on a server.

Usage:
  mostra share <artifact> [<server>] [flags]

Before you run it:
  A page several people answer takes one answer from each with submission: { policy: "once", scope: "per-viewer" } in its defineArtifact, or rounds with { policy: "epochs" }; under once for the whole page, the first answer closes it for everyone.

Arguments:
  <artifact>                   The artifact: its source path or its ID.
  <server>                     With --cloud: the server's address. Default: the server signed in to last.

Flags:
  --cloud                      Host it on a remote server you signed in to with mostra login: the link keeps working while this machine sleeps.
  --tailnet                    Share inside your tailnet through Tailscale Serve; each viewer is their tailnet identity.
  --public                     Share publicly: anyone with the link can open it until it expires.
  --via <tunnel>               The public tunnel: a Cloudflare quick tunnel (no account), or Tailscale Funnel (shows your device's tailnet name). (cloudflare, funnel) Default: cloudflare.
  --ttl <d>                    How long the link works, such as 30m or 24h. Public: 1h by default, 7d at most.
  --scope <a,b>                The link's scopes: view, draft, submit, review, signal, action:*. Default: all.
  --viewer <ref>               The person the link is for, by your own stable key for them; without it, each link is a viewer of its own.
  --viewer-name <name>         The display name of --viewer.
  --respondent <ref,…>         With --cloud, the people you expect answers from, by your own key for each: each gets a personal link (mostra roster).
  --keep-hosted-state          With --cloud, keep the shared state the hosted copy already holds instead of carrying this home's there.
  --request-id <id>            Make a retried share return the same share instead of opening another.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ShareStartResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra share ./sidebar-review --cloud
```

## mostra share stop

```text
Stop a share, or every share of an artifact: its link stops working and its tunnel closes.

Usage:
  mostra share stop <target>

Arguments:
  <target>                     A share's ID (shr_…), or an artifact's source path or ID.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ShareStopResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra share stop ./sidebar-review
```

## mostra share list

```text
List the active shares, of every artifact or of one; --all adds the ones that ended.

Usage:
  mostra share list [<artifact>] [flags]

Arguments:
  <artifact>                   Only this artifact's shares: its source path or ID.

Flags:
  --all                        Also list shares that ended, and why.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ShareListResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra share list --all
```

## mostra login

```text
Sign this machine's Mostra in to a remote server, so mostra share --cloud can host pages there.

Usage:
  mostra login [<server>] [flags]

Arguments:
  <server>                     The server's address, such as https://api.example.com. Default: the server signed in to last.

Flags:
  --default                    Ask to make this machine the account's default, the one chat apps build pages on: the page you approve it on offers a box to tick.
  --authoring                  Let chat apps you've allowed build pages on this machine, which runs their code here. Off unless given; signing in again without it turns it off.
  --key-file <string>          Link with a key the server's operator issued for an account, read from this file, instead of a person's sign-in (for an always-on machine).

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: RemoteLoginWaitResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra login https://api.example.com
```

## mostra logout

```text
Sign this machine's Mostra out of a remote server; its hosted pages keep working, and their answers wait for the next sign-in.

Usage:
  mostra logout [<server>] [flags]

Arguments:
  <server>                     The server's address. Default: the server signed in to last.

Flags:
  --forget                     Also forget this machine's link to the server: the pages it shared there are no longer its own.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: RemoteLogoutResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra logout
```

## mostra pause

```text
Pause an artifact: its pages stay viewable and its links valid, but it takes no answers and runs no actions until resumed.

Usage:
  mostra pause <artifact> [flags]

Arguments:
  <artifact>                   The artifact: its source path or its ID.

Flags:
  --reason <string>            Why, shown to the page's viewers beside the paused notice.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ArtifactPauseResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra pause ./survey --reason "Closed for review until Monday"
```

## mostra resume

```text
Resume a paused artifact: it takes answers and runs actions again.

Usage:
  mostra resume <artifact>

Arguments:
  <artifact>                   The artifact: its source path or its ID.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ArtifactPauseResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra resume ./survey
```

## mostra roster add

```text
Name the people an artifact expects answers from; each gets a personal link that acts as them.

Usage:
  mostra roster add <artifact> [<ref…>] [flags]

Arguments:
  <artifact>                   The artifact: its source path or its ID.
  <ref>                        Each respondent, by your own stable key for them (an email, an account ID).

Flags:
  --name <name>                The display name of the one respondent given.
  --email <address>            Where a remote server that sends invitations writes to the one respondent given.
  --file <path>                Read respondents from a JSON file: [{ ref, name?, email? }].
  --stdin                      Read respondents as JSON from stdin.
  --scope <a,b>                The personal links' scopes: view, draft, submit, review, signal, action:*. Default: all.
  --ttl <d>                    How long the personal links work, such as 7d. Default: no limit.
  --request-id <id>            Make a retry return the first attempt's links.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: RosterAddResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra roster add ./retro ada@example.com grace@example.com
```

## mostra roster get

```text
Show who an artifact expects answers from and where each stands: not opened, drafting or submitted.

Usage:
  mostra roster get <artifact>

Arguments:
  <artifact>                   The artifact: its source path or its ID.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: Roster (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra roster get ./retro
```

## mostra roster remove

```text
Stop expecting answers from respondents; their links, drafts and submissions stay as they are.

Usage:
  mostra roster remove <artifact> <ref…> [flags]

Arguments:
  <artifact>                   The artifact: its source path or its ID.
  <ref>                        Each respondent to remove, by their ref.

Flags:
  --request-id <id>            Make a retry return the first attempt's result.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: RosterRemoveResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra roster remove ./retro grace@example.com
```

## mostra wait

```text
Block until an artifact's submission, signal, state change or event; still_waiting on timeout.

Usage:
  mostra wait <artifact> [flags]

Before you run it:
  For several people: --until submitted:all waits for everyone named with mostra roster add or share --respondent, and submitted:<N> for N answers.

Arguments:
  <artifact>                   The artifact: its source path or its ID.

Flags:
  --until <condition>          submitted, submitted:all (every expected respondent), submitted:<N>, signal:<name>, state:<fieldId> or event:<type>.
  --after <cursor>             Wait for what comes after this cursor. Default: the latest publish.
  --timeout <d>                Stop waiting after this long, with still_waiting and exit 5. Default: no limit.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --help                       Show this command's help; with --json, its definition.

Output: WaitResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  5  still waiting (the wait timed out; the result says where to resume)

Example:
  mostra wait ./sidebar-review --until submitted --timeout 30m
```

## mostra results

```text
Print an artifact's submission in full: answers, state, choices, comments, actions and signals.

Usage:
  mostra results <artifact> [flags]

Arguments:
  <artifact>                   The artifact: its source path or its ID.

Flags:
  --submission <id>            This submission instead of the latest.
  --all                        Every submission, oldest first (a survey's, a team's), instead of the latest.
  --after <cursor>             With --all, only submissions after this cursor.
  --format <format>            Markdown or JSON. Default: Markdown, or JSON with --json. (md, json)

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: Results (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra results ./sidebar-review
```

## mostra review export

```text
Print an artifact's review: its choices and comment threads, each with where it points and the path of its crop.

Usage:
  mostra review export <artifact> [flags]

Arguments:
  <artifact>                   The artifact: its source path or its ID.

Flags:
  --submission <id>            The review a submission carried instead of the threads as they stand now.
  --format <format>            Markdown or JSON. Default: Markdown, or JSON with --json. (md, json)
  --out <dir>                  Write review.md or review.json into this directory, with each crop in crops/.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ReviewExportResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra review export ./sidebar-review --out ./review
```

## mostra state get

```text
Read an artifact's state: the fields every viewer shares, with their revisions.

Usage:
  mostra state get <artifact> [<id…>]

Arguments:
  <artifact>                   The artifact: its source path or its ID.
  <id>                         Only these field IDs.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: StateGetResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra state get ./tasks priorities
```

## mostra state set

```text
Set one field of an artifact's state; viewers see it at once.

Usage:
  mostra state set <artifact> <id> <value> [flags]

Arguments:
  <artifact>                   The artifact: its source path or its ID.
  <id>                         The field ID.
  <value>                      The value, as JSON.

Flags:
  --base <revision>            Write only if the fields are unchanged since this revision; else a conflict (exit 6).
  --as <actor>                 Who the change is attributed to. (agent, host) Default: agent.
  --mutation-id <mut_…>        Make a retry return the first attempt's result.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: StatePatchResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)
  6  conflict (already submitted, a compare-and-set mismatch, a reused request ID)

Example:
  mostra state set ./tasks priorities '["Ship the CLI"]'
```

## mostra state patch

```text
Change several fields of an artifact's state in one revision: [{ id, value } | { id, delete: true }].

Usage:
  mostra state patch <artifact> [flags]

Arguments:
  <artifact>                   The artifact: its source path or its ID.

Flags:
  --ops <json>                 The operations, as JSON.
  --file <path>                Read the operations from a JSON file.
  --stdin                      Read the operations from stdin.
  --base <revision>            Write only if the fields are unchanged since this revision; else a conflict (exit 6).
  --as <actor>                 Who the change is attributed to. (agent, host) Default: agent.
  --mutation-id <mut_…>        Make a retry return the first attempt's result.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: StatePatchResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)
  6  conflict (already submitted, a compare-and-set mismatch, a reused request ID)

Example:
  mostra state patch ./tasks --file ops.json
```

## mostra push

```text
Push a value into an artifact's live source; pages showing it update at once.

Usage:
  mostra push <artifact> <key> [flags]

Arguments:
  <artifact>                   The artifact: its source path or its ID.
  <key>                        The live source's key: its export name in live.ts, or a new one.

Flags:
  --value <json>               The value, as JSON.
  --file <path>                Read the value from a JSON file.
  --stdin                      Read the value from stdin.
  --append                     Add the value to the source's ring instead of replacing it.
  --request-id <id>            Make a retry return the first attempt's revision.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: LivePushResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra push ./dashboard prices --value '{"btc": 64000}'
```

## mostra add

```text
Add npm packages to an artifact's lockfile, or copy source-pack items (the kit's, or any shadcn registry item) into it.

Usage:
  mostra add <package…> [flags]

Arguments:
  <package>                    Items: a kit part by name (button, dialog, mostra-questionnaire), a URL, a local .json, owner/repo/item on GitHub, @namespace/item, plugin:<package>/<item>; or npm specs (name, name@version, name@range, name@tag). A bare name the kit has is its item.

Flags:
  --artifact <path|id>         The artifact. Default: the one in the current directory.
  --overwrite                  Replace files of the artifact that an item writes with other content.
  --accept-license <id>        Acknowledge a license the items' packages bring (LicenseRef-…), recorded in the lockfile.
  --request-id <id>            Make a retry return the first attempt's result.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: DepsAddResult | PackAddResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra add button dialog --artifact ./review
```

## mostra plugin add

```text
Install plugins for an artifact or the home, checking their contracts, conflicts and licenses first.

Usage:
  mostra plugin add <package…> [flags]

Arguments:
  <package>                    npm specs of the plugins: name, name@version or name@range.

Flags:
  --artifact <path|id>         The artifact whose lockfile records the plugins. Default: the one in the current directory.
  --global                     The home's own plugins instead, for every artifact of the home (exporters and CLI commands only).
  --accept-license <id>        Acknowledge a license the install brings (LicenseRef-Remotion), recorded in the lockfile. Repeat or comma-separate.
  --request-id <id>            Make a retry return the first attempt's result.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: PluginAddResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra plugin add mostra-plugin-pdf --artifact ./report
```

## mostra plugin list

```text
List an artifact's plugins, or the home's, in load order, as verify and publish load them now.

Usage:
  mostra plugin list [flags]

Flags:
  --artifact <path|id>         The artifact whose lockfile records the plugins. Default: the one in the current directory.
  --global                     The home's own plugins instead, for every artifact of the home (exporters and CLI commands only).

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: PluginListResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra plugin list --artifact ./report
```

## mostra plugin remove

```text
Take plugins out of an artifact's lockfile, or the home's.

Usage:
  mostra plugin remove <package…> [flags]

Arguments:
  <package>                    The plugins' package names.

Flags:
  --artifact <path|id>         The artifact whose lockfile records the plugins. Default: the one in the current directory.
  --global                     The home's own plugins instead, for every artifact of the home (exporters and CLI commands only).
  --request-id <id>            Make a retry return the first attempt's result.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: PluginRemoveResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra plugin remove mostra-plugin-pdf --artifact ./report
```

## mostra plugin validate

```text
Check a plugin package as Mostra would load it: its manifest, contract ranges, entries and licenses.

Usage:
  mostra plugin validate [<dir>] [flags]

Arguments:
  <dir>                        The plugin's package directory. Default: the current directory.

Flags:
  --accept-license <id>        Acknowledge a license the install brings (LicenseRef-Remotion), recorded in the lockfile. Repeat or comma-separate.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: PluginValidateResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra plugin validate ./my-plugin
```

## mostra theme list

```text
List the themes a page can wear (kit.theme): the built-in ones and those an artifact's plugins add.

Usage:
  mostra theme list [flags]

Flags:
  --artifact <path|id>         Also list the themes this artifact's plugins add, and the stack it wears.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ThemeListResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra theme list --artifact ./review
```

## mostra theme show

```text
Show what a theme or a stack sets (faces, every token in light and dark), or what an artifact wears.

Usage:
  mostra theme show [<theme…>] [flags]

Arguments:
  <theme>                      A theme, or a stack in order (studio ./brand.css); default: the artifact's own stack.

Flags:
  --artifact <path|id>         The artifact whose stack to show, or for which to resolve the themes given.
  --css                        Also print the stylesheet the build takes.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ThemeShowResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra theme show arcata --css
```

## mostra export

```text
Write a published version out of the home: its page as files, one HTML file or a snapshot, or a bundle another home can run.

Usage:
  mostra export <artifact> [flags]

Arguments:
  <artifact>                   The artifact: its source path or its ID.

Flags:
  --as <exporter>              What to write: `static`, the page as a folder that opens from disk and on any static host; `html`, the page as one file; `snapshot`, the page with its answers and state frozen; `bundle`, the version's builds, manifest, lockfile and source; or the ID of an exporter a plugin of the artifact or the home contributes. Default: bundle.
  --base <path>                `static` and `snapshot`: the path the folder will be served from (`/my-repo/`); each demo is built again under it, so it works fully there.
  --strict                     With --as static, html or snapshot: fail, writing nothing, when the export would lose anything its warnings name.
  --submission <id>            `snapshot`: freeze this submission's answers and state instead of your own answers now.
  --no-shared-state            `snapshot`: leave the artifact's shared state out, which may hold other people's answers.
  --option <name=value>        An option for a plugin's exporter; its value is read as JSON when it parses.
  --out <path>                 Where: a new directory (a bundle or a snapshot: one archive when it ends in .tar.zst; `html`: one file).
  --version <number|id>        The version. Default: the latest.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ArtifactExportResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra export ./sidebar-review --as static --out ./sidebar-review-page
```

## mostra demo build

```text
Build an artifact's demos now, as verify and publish do, and report each build with its log when it fails.

Usage:
  mostra demo build [<path>] [flags]

Arguments:
  <path>                       The artifact: its source path or its ID. Default: the current directory.

Flags:
  --demo <name>                One demo, by its name in the manifest.
  --force                      Build again even when an unchanged build is in the cache.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: DemoBuildResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra demo build ./launch-review --demo app
```

## mostra run

```text
Make a bundle `mostra export` wrote a version of this home, with the same IDs, and print its link. Its server code runs on this machine.

Usage:
  mostra run <bundle> [flags]

Arguments:
  <bundle>                     The bundle: its directory or its .tar.zst archive.

Flags:
  --into-existing              Add the bundle's version to the artifact this home already has with the bundle's ID. Without it, such a bundle is refused.
  --request-id <id>            Make a retry return the first attempt's receipt.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: PublishReceipt (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra run ./sidebar-review.tar.zst
```

## mostra secret set

```text
Store a secret that server code reads with secret(name); the value comes from stdin and is never shown.

Usage:
  mostra secret set <name> [flags]

Arguments:
  <name>                       Letters, digits, _, . and -, starting with a letter or _.

Flags:
  --artifact <path|id>         The artifact's own secret, instead of one the whole home shares.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: SecretEntry (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra secret set MAIL_TOKEN --artifact ./inbox < token.txt
```

## mostra secret list

```text
List the secrets' names and scopes; values are never shown.

Usage:
  mostra secret list [flags]

Flags:
  --artifact <path|id>         The artifact's own secret, instead of one the whole home shares.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: SecretListResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra secret list --artifact ./inbox
```

## mostra secret rm

```text
Delete a secret.

Usage:
  mostra secret rm <name> [flags]

Arguments:
  <name>                       The secret's name.

Flags:
  --artifact <path|id>         The artifact's own secret, instead of one the whole home shares.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: SecretDeleteResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra secret rm MAIL_TOKEN --artifact ./inbox
```

## mostra list

```text
List the home's published artifacts.

Usage:
  mostra list [flags]

Flags:
  --family <family>            Only artifacts of this family.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ArtifactListResult (mostra docs cli)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra list --family dashboard
```

## mostra status

```text
Show the instance (processes, workers, deliveries) or one artifact (versions, policy, links).

Usage:
  mostra status [<artifact>]

Arguments:
  <artifact>                   An artifact: its source path or its ID.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: InstanceStatusResult or ArtifactDetail (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra status ./sidebar-review
```

## mostra daemon start

```text
Start the home's daemon, or find the one already running.

Usage:
  mostra daemon start

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: DaemonStatus (mostra docs cli)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra daemon start
```

## mostra daemon stop

```text
Stop the home's daemon; open pages reconnect when it starts again.

Usage:
  mostra daemon stop

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: DaemonStop (mostra docs cli)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra daemon stop
```

## mostra daemon restart

```text
Stop the home's daemon and start it again, for instance after an update.

Usage:
  mostra daemon restart

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: DaemonStatus (mostra docs cli)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra daemon restart
```

## mostra daemon status

```text
Whether the home's daemon runs, when it would exit for lack of work, and its login service.

Usage:
  mostra daemon status

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: DaemonStatus (mostra docs cli)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra daemon status
```

## mostra daemon install

```text
Run the home's daemon as a login service (launchd, systemd or Task Scheduler), so links answer at any hour.

Usage:
  mostra daemon install [flags]

Flags:
  --no-start                   Write or remove the service's definition without asking launchd, systemd or Task Scheduler to load it.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ServiceStatus (mostra docs cli)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra daemon install
```

## mostra daemon uninstall

```text
Remove the home's login service; the daemon then exits after 30 idle minutes.

Usage:
  mostra daemon uninstall [flags]

Flags:
  --no-start                   Write or remove the service's definition without asking launchd, systemd or Task Scheduler to load it.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: ServiceStatus (mostra docs cli)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra daemon uninstall
```

## mostra host

```text
Speak the host protocol on stdin and stdout, for a host that spawns Mostra; it sends no telemetry.

Usage:
  mostra host [flags]

Flags:
  --bind <address>             Serve viewers on this address instead of 127.0.0.1.
  --url-host <name>            The host name links use; a wildcard --bind needs it.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --help                       Show this command's help; with --json, its definition.

Output: the host protocol (INTERFACES §6) (mostra docs cli)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)

Example:
  mostra host --home ~/.my-host/mostra
```

## mostra mcp

```text
Run Mostra's MCP server, so an MCP client can create, verify and publish artifacts, wait for answers and read results.

Usage:
  mostra mcp [flags]

Flags:
  --http                       Serve Streamable HTTP at /mcp instead of stdio; every request needs Authorization: Bearer <token>.
  --port <port>                With --http, the port; default one the system picks.
  --bind <address>             With --http, listen on this address instead of 127.0.0.1.
  --url-host <name>            With --http, the host name clients use; a wildcard --bind needs it.
  --workspace <dir>            Where relative artifact directories and new artifacts go. Default: MOSTRA_MCP_WORKSPACE, else ~/mostra-artifacts.
  --embedded                   This server runs on someone's behalf (a harness plugin or another host started it), so it sends no telemetry.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --help                       Show this command's help; with --json, its definition.

Output: the MCP protocol on stdin and stdout, or over HTTP (mostra docs cli)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)

Example:
  mostra mcp
```

## mostra docs

```text
Print Mostra's reference: the guide to writing artifacts, the CLI, telemetry, and every diagnostic code's page.

Usage:
  mostra docs [<topic>]

Arguments:
  <topic>                      A topic or a diagnostic code. Default: the index.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: DocsPage (mostra docs cli)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra docs MOSTRA_DEP_MISSING
```

## mostra doctor

```text
Check the platform, the runtime, the home, its daemon and ledger, and the login service.

Usage:
  mostra doctor [flags]

Flags:
  --deep                       Also hash every version against its recorded output digest.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: DoctorResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra doctor
```

## mostra gc

```text
Remove what nothing references: unreferenced versions' files, unused packages and caches.

Usage:
  mostra gc [flags]

Flags:
  --dry-run                    List what a run would remove, and remove nothing.
  --compact-events             Also replace events before --before with one summary per artifact.
  --before <cursor>            The cursor --compact-events compacts before.

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: GcRunResult (mostra docs cli)

Exit codes:
  0  success
  1  artifact failure (verify failed, publish refused, the artifact's state refused the request)
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra gc --dry-run
```

## mostra telemetry status

```text
Whether the CLI sends anonymous usage data, and why.

Usage:
  mostra telemetry status

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: TelemetryStatus (mostra docs telemetry)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra telemetry status
```

## mostra telemetry on

```text
Send anonymous usage data from this CLI; the notice says what it contains.

Usage:
  mostra telemetry on

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: TelemetryStatus (mostra docs telemetry)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra telemetry on
```

## mostra telemetry off

```text
Stop sending usage data, and delete the install ID and any unsent events.

Usage:
  mostra telemetry off

Global flags:
  --json                       Print one JSON envelope on stdout (NDJSON for streams).
  --home <dir>                 Use this Mostra home instead of MOSTRA_HOME or the default.
  --cwd <dir>                  Resolve relative paths from this directory.
  --timeout <d>                Give up on the instance after this long (exit 4), such as 30s or 5m.
  --help                       Show this command's help; with --json, its definition.

Output: TelemetryStatus (mostra docs telemetry)

Exit codes:
  0  success
  2  usage error
  3  environment error (no runtime, browser or socket; the home; an unsupported platform)
  4  timeout (--timeout passed)

Example:
  mostra telemetry off
```
