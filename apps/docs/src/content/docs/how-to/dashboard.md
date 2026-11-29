---
title: A dashboard that updates itself
description: A page people keep open for days, with numbers that refresh on their own and a list the team and the agent both edit.
---

Most pages are answered once. A dashboard stays open: its numbers refresh while someone looks, the agent updates it as it learns, and people change it too. Mostra gives such a page three things: live sources, shared state, and the `none` policy, which means the page never submits.

Start from the [dashboard](/gallery/template-dashboard) or the [task board](/gallery/template-tasks):

```sh
mostra new ./support --template dashboard --title "Support this week"
```

## Numbers that refresh themselves

A live source is a value the page reads that changes without a new version. It's defined in `live.ts`, next to the page:

```ts
import { defineLive, secret } from "@mostra/server";

export const support = defineLive({
  refresh: "1m",
  load: async () => {
    const response = await fetch("https://helpdesk.example/api/stats", {
      headers: { authorization: `Bearer ${secret("HELPDESK_TOKEN")}` },
    });
    return (await response.json()) as { open: number; firstResponseMinutes: number };
  },
});
```

The page reads it with `useLive("support")`. It loads again every minute while anyone looks, runs on your machine with the secret you set once (`mostra secret set HELPDESK_TOKEN`), and the secret never reaches the page. A value the agent computes itself goes in with `mostra push`, after `live.ts` declares its key.

## A list everyone edits

A field with `scope: "artifact"` is shared: every viewer and the agent read and write the same value.

```sh
mostra state set ./support priorities '[{"id":"p-1","title":"Close the refund backlog","done":false}]'
mostra wait ./support --until state:priorities --timeout 1h
```

Two writers changing one field at once get a conflict to settle, never a silent overwrite: the page shows both values, and the CLI exits 6 when `--base` names a revision someone else has moved past.

## No Submit

`submission: { policy: "none" }` in the manifest removes the Submit button. The page talks to the agent through its shared state, through signals (`useSignal` on the page, `mostra wait ./support --until signal:<name>` for the agent), and through actions the page runs.

## Keeping it open all week

- **Always on.** `mostra daemon install` runs Mostra as a login service, so the page stays reachable after a restart. `mostra doctor` warns when a page like this has none.
- **New versions.** Publish again whenever the dashboard grows a panel. Open pages offer the new version, and people who choose "Always follow this artifact" get each one as soon as nothing they typed is unsaved. Shared state carries over.
- **Growth.** Mostra keeps every version and event until `mostra gc` collects what nothing refers to; `mostra gc --compact-events --before <cursor>` replaces a long-lived page's events before a cursor (the `cursor` of any `mostra wait <dir> --until event:state.changed --json` answer) with one summary.

The guide's [long-lived reference](/guide/long-lived) has every detail.
