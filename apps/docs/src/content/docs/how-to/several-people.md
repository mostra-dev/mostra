---
title: Wait for several people
description: Send one page to a team, give each person their own link, and wake the agent once everyone has answered.
---

One page, several named people, one answer each, and an agent that carries on only when the last one is in. Mostra keeps a roster of who is expected, gives each person a personal link that acts as them, and tells the agent when the roster is complete.

Start from the [date poll](/gallery/template-date-poll) or the [panel scorecard](/gallery/template-panel):

```sh
mostra new ./retro --template date-poll --title "Sprint 14: when do we meet?"
```

## 1. One answer per person

The manifest asks for one submission from each person:

```tsx
export const artifact = defineArtifact({
  title: "Sprint 14 retro",
  submission: { policy: "once", scope: "per-viewer" },
  team: { visibility: "counts" },
});
```

`epochs` instead lets each person answer again in rounds; a round ends when everyone has answered.

## 2. Name the people

After `mostra publish ./retro`:

```sh
mostra roster add ./retro ada@example.com grace@example.com alan@example.com
mostra roster add ./retro ada@example.com --name "Ada Lovelace"
```

Each ref is your own stable key for a person. Each person gets a personal link: their own draft, their own submission, their name on what they change. Send each link to its person only; a link sent to two people makes them one respondent. On a [remote server](/remote-servers), `mostra share ./retro --cloud --respondent ada@example.com,grace@example.com` hosts the page and names them at once.

## 3. Wait for everyone

```sh
mostra wait ./retro --until submitted:all --timeout 1d
mostra results ./retro --all
```

`submitted:all` returns once every expected person has submitted. `mostra roster get ./retro` shows who is `not-opened`, `drafting` or `submitted`, so the agent can nudge the late ones. `--until submitted:3` waits for any three answers instead.

## What people see of each other

| `team.visibility` | Each person sees |
|---|---|
| `"private"` (default) | Only their own answer |
| `"counts"` | Also how many have answered |
| `"names"` | Also who has answered, and who is on the page now, with their cursor |

The page shows the others in its own design, through `useRespondents()` and `usePresence()`: "3 of 5 answered", a list of names, cursors. The [teams](/teams) page and the guide's [teams reference](/guide/teams) have the details, including shared fields every person edits with their name on each change.
