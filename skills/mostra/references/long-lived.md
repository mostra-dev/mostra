# Long-lived pages: shared state, live data, always on

A dashboard open all week, a task list a team works through, a status page you keep updating: these pages don't end in one submission. They use the `none` policy (no Submit), shared fields, live sources, actions and signals.

## Contents

- Shared state
- Live data
- Talking without a Submit
- New versions of a page people keep open
- Always on

## Shared state

A field with `scope: "artifact"` is shared: every viewer sees and edits the same value, and so can you from the command line.

```tsx
import { useField } from "@mostra/react";

type Task = { id: string; title: string; done: boolean };

function Tasks() {
  const [tasks, setTasks, meta] = useField("tasks", [] as Task[], { label: "Tasks", scope: "artifact" });
  // meta.updatedBy: { kind: "viewer" | "agent" | "host", name? } of the last change
  const toggle = (id: string) =>
    setTasks((list) => list.map((task) => (task.id === id ? { ...task, done: !task.done } : task)));
  return (
    <ul>
      {tasks.map((task) => (
        <li key={task.id}>
          <label>
            <input type="checkbox" checked={task.done} onChange={() => toggle(task.id)} /> {task.title}
          </label>
        </li>
      ))}
      {meta.updatedBy && <li className="text-sm text-muted-foreground">Last changed by {meta.updatedBy.name ?? meta.updatedBy.kind}</li>}
    </ul>
  );
}
```

```sh
mostra state get ./tasks                                   # every shared field, with the revision
mostra state set ./tasks priorities '["Ship the CLI"]'      # one field, as the agent
mostra state patch ./tasks --ops '[{"id":"tasks","value":[]},{"id":"old","delete":true}]'
mostra state set ./tasks priorities '["Ship the CLI","Fix #12"]' --base 41   # only if unchanged since revision 41, else exit 6
mostra wait ./tasks --until state:tasks --timeout 1h        # when a person changes it
```

- Writes are compare-and-set per field. Two writers changing the same field get a conflict, never a silent overwrite: the page shows `meta.conflict`, and the CLI exits 6 when `--base` is stale. Read again, merge, write again.
- Server code writes the same fields with `state.set(id, value)` and `state.patch(ops)` from `@mostra/server`.
- A person's own fields (the default `scope: "viewer"`) stay private to their link; shared fields are the same for everyone.

## Live data

A live source is a value that updates without a new version: prices, build status, a feed. Define producers in `live.ts` (this exact name):

```ts
// live.ts
import { readFile } from "node:fs/promises";
import { defineLive, secret } from "@mostra/server";

export const builds = defineLive({
  refresh: "30s",                                  // load again every 30 s while someone looks
  load: async () => {
    const response = await fetch("https://ci.example/api/builds", {
      headers: { authorization: `Bearer ${secret("CI_TOKEN")}` },
    });
    return (await response.json()) as { passing: number; failing: number };
  },
});

export const latency = defineLive({
  ring: 600,                                       // keep the last 600 values for charts
  stream: async function* (signal) {
    while (!signal.aborted) {
      const started = performance.now();
      await fetch("https://api.example/health", { signal });
      yield { at: Date.now(), ms: Math.round(performance.now() - started) };
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  },
});

export const config = defineLive({                 // load again when a watched file changes
  watch: "data/*.json",
  load: async () => JSON.parse(await readFile("data/config.json", "utf8")) as Record<string, unknown>,
});
```

`watch` paths are relative to the artifact's folder, and only files inside it are watched: link or copy a file from elsewhere into it.

```tsx
import { useLive } from "@mostra/react";

function Builds() {
  const builds = useLive("builds");                                    // { data, isLoading, error, refresh(), revision, at }
  const latency = useLive("latency", { mode: "append", window: 300 }); // data: the last 300 values
  if (builds.isLoading) return <p>Loading builds…</p>;
  return (
    <p>
      {builds.data?.passing} passing, {builds.data?.failing} failing; {latency.data?.length ?? 0} latency samples
    </p>
  );
}
```

- A source needs `load`, `stream` or both. `refresh` is `1s` to `24h`. `always: true` keeps it running with nobody looking; otherwise producers run while a page shows the source and stop a minute after.
- The latest value is kept, so a page opening later shows it at once, with `at` saying when it was produced. A failing producer sets `error` and keeps the last good value; show both.
- `useLive` keys and value types come from `live.ts` automatically.
- In an export of the page, `frozen` is `true`: `data` is the value when it was exported, from `at`. Say so beside it ("as of …").
- You can feed a source from outside too, with no `live.ts` entry needed: `mostra push ./dash deploys --value '{"today":14}'`, or `--append` to add to its ring. Values are up to 4 MiB. Before its first push such a source isn't loading: `data` is `undefined` and `isLoading` is false, so show an empty state ("No deploys pushed yet").
- When the artifact also has a `live.ts`, `useLive` only takes the keys it defines, so declare a pushed key's type in a file of its own:

  ```ts
  // pushed.d.ts
  import "@mostra/react";

  declare module "@mostra/react" {
    interface LiveSources {
      deploys: { today: number };
    }
  }
  ```
- Live updates aren't events: nothing wakes you when they change.

## Talking without a Submit

With `{ policy: "none" }` the page has no Submit. It talks to you through:

- shared fields you watch with `mostra wait <dir> --until state:<fieldId>`;
- signals the page sends (`useSignal`) or server code raises (`signal()`), watched with `mostra wait <dir> --until signal:<name>`, which prints each signal's payload;
- actions that do the work themselves ([server.md](server.md)).

`mostra wait <dir> --until submitted` is refused under `none` (`MOSTRA_SUBMIT_POLICY_NONE`), and `mostra results` has no submission to show: read what the page keeps with `mostra state get <dir>`.

## New versions of a page people keep open

Publishing again shows a banner on open pages: "Switch", "Always follow this artifact" and "Later". A person who chose to follow gets new versions by themselves, unless they have unsaved edits or answers that wouldn't carry over. Keep field IDs stable so nothing is left behind.

## Always on

Mostra's background process stops after 30 idle minutes, and links stop answering until a command starts it again. A page that must answer at any hour needs the login service:

```sh
mostra daemon install     # launchd on macOS, systemd on Linux, Task Scheduler on Windows
mostra daemon status
mostra doctor             # warns about `none` pages in a home without it
```

`mostra daemon uninstall` removes it again.
