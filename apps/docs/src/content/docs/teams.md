---
title: Teams
description: Pages several people answer or work in together, with each person's own link, who has answered, who is here, and who changed what.
---

A page can be one person's, or a team's. Mostra's team features are data the page shows in its own design: nothing is drawn around the page about other people.

| What | How |
|---|---|
| **Who should answer** | A roster of expected people: `mostra roster add <dir> <ref>…`, each with a personal link that acts as them |
| **Wait for everyone** | `mostra wait <dir> --until submitted:all`, or `submitted:<N>` for any N answers |
| **Who has answered** | `useRespondents()` on the page: counts, and each person's status as far as the page's visibility allows; `mostra roster get <dir>` for the agent |
| **Who is here now** | `usePresence({ cursor, selection })`: the people on the page, their pointers and what they have focused. Never stored |
| **Who changed what** | A shared field's `meta.updatedBy`: the person, or the agent, behind the last change. Two people changing one field at once get a conflict, never a silent overwrite |
| **What people see of each other** | The manifest's `team: { visibility }`: `"private"` (default), `"counts"` or `"names"` |

The page's owner always sees everyone, and the agent sees everything through `mostra roster get <dir>` and `mostra results <dir> --all`.

## Where to start

- [Wait for several people](/how-to/several-people): one page, a named team, one answer each.
- The [date poll](/gallery/template-date-poll) and [panel scorecard](/gallery/template-panel) templates: a team form with "everyone answered".
- The [task board](/gallery/template-tasks) template: a long-lived page a team edits together, every change attributed.
- The guide's [teams reference](/guide/teams), with every hook and option.

On a [remote server](/remote-servers), `mostra share <dir> --cloud --respondent <ref>,<ref>` hosts the page and names its respondents in one step, and the people who answer can sign in so their names come from their account rather than from the link.
