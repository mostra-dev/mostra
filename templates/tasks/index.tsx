import { Page } from "@mostra/kit/layout";
import { defineArtifact, useField, usePresence } from "@mostra/react";
import { useEffect } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const artifact = defineArtifact({
  title: "Launch week: who does what",
  description:
    "The team's tasks for the launch on 9 March. Add, take and move tasks; everyone sees each change with who made it, and I post my own updates here too.",
  family: "tasks",
  submission: { policy: "none" },
  team: { visibility: "names" },
  kit: { theme: "arcata" },
});

type Status = "todo" | "doing" | "done";

interface Task {
  readonly title: string;
  readonly status: Status;
  readonly owner: string;
}

const COLUMNS: readonly { id: Status; title: string }[] = [
  { id: "todo", title: "To do" },
  { id: "doing", title: "Doing" },
  { id: "done", title: "Done" },
];

/** The board's first tasks. Each task is its own shared field, so each change is attributed. */
const FIRST: Readonly<Record<string, Task>> = {
  "t-press": { title: "Send the press kit to the 12 outlets", status: "doing", owner: "Priya" },
  "t-pricing": { title: "Final check of the pricing page", status: "todo", owner: "" },
  "t-video": { title: "Cut the 60-second launch video", status: "doing", owner: "Tomás" },
  "t-faq": { title: "Write the support FAQ", status: "done", owner: "Lena" },
  "t-status": { title: "Set up the status page", status: "todo", owner: "" },
};

/** What a card offers from each status. */
const MOVES: Readonly<Record<Status, readonly { to: Status; label: string }[]>> = {
  todo: [
    { to: "doing", label: "Start" },
    { to: "done", label: "Mark done" },
  ],
  doing: [
    { to: "done", label: "Mark done" },
    { to: "todo", label: "Not started" },
  ],
  done: [{ to: "todo", label: "Reopen" }],
};

/** Where each status sits: its column on a wide screen, its group's place on a phone. */
const PLACE: Readonly<Record<Status, string>> = {
  todo: "order-1 md:col-start-1",
  doing: "order-3 md:col-start-2",
  done: "order-5 md:col-start-3",
};
const CARD_PLACE: Readonly<Record<Status, string>> = {
  todo: "order-2 md:col-start-1",
  doing: "order-4 md:col-start-2",
  done: "order-6 md:col-start-3",
};

/** Titles of tasks just added on this page, until their own field holds them. */
const pending = new Map<string, Task>();

const ago = (at: string | undefined): string => {
  if (!at) return "";
  const minutes = Math.round((Date.now() - Date.parse(at)) / 60_000);
  return minutes < 1
    ? "just now"
    : minutes < 60
      ? `${minutes} min ago`
      : `${Math.round(minutes / 60)} h ago`;
};

function TaskCard({ id, me }: { id: string; me: string }) {
  const [task, setTask, meta] = useField<Task>(
    `tasks.${id}`,
    FIRST[id] ?? { title: "", status: "todo", owner: "" },
    { label: FIRST[id]?.title ?? "Task", scope: "artifact" },
  );
  useEffect(() => {
    const added = pending.get(id);
    if (added) {
      pending.delete(id);
      setTask(added);
    }
  }, [id, setTask]);
  const who = meta.updatedBy;
  const move = (status: Status) => setTask((current) => ({ ...current, status }));
  return (
    <li
      className={`${CARD_PLACE[task.status]} grid gap-3 rounded-card bg-card p-4 shadow-card`}
      data-presence-id={`task-${id}`}
      aria-label={`${task.title}: ${COLUMNS.find((c) => c.id === task.status)?.title ?? ""}`}
    >
      <p className={task.status === "done" ? "text-muted-foreground line-through" : ""}>
        {task.title}
      </p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {task.owner ? (
          <Badge variant="outline">{task.owner}</Badge>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setTask((t) => ({ ...t, owner: me }))}>
            Take it
          </Button>
        )}
        {MOVES[task.status].map((next) => (
          <Button key={next.to} size="sm" variant="ghost" onClick={() => move(next.to)}>
            {next.label}
          </Button>
        ))}
      </div>
      {who && (
        <p className="text-xs text-muted-foreground">
          {who.self ? "You" : (who.name ?? (who.kind === "agent" ? "The agent" : "Someone"))}{" "}
          changed this {ago(who.at)}
        </p>
      )}
      {meta.conflict && (
        <div role="alert" className="grid gap-2 rounded-control bg-muted p-3 text-sm">
          <p>
            Someone changed this task at the same time: it now says "{meta.conflict.theirs.title}",{" "}
            {meta.conflict.theirs.status}.
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={meta.conflict.keepMine}>
              Keep mine
            </Button>
            <Button size="sm" variant="outline" onClick={meta.conflict.takeTheirs}>
              Take theirs
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Who is on the board right now, as the manifest's visibility allows. */
function HereNow() {
  const presence = usePresence({ selection: true });
  if (presence.status !== "present" || presence.others.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground" aria-live="polite">
      Here now: {presence.others.map((peer) => peer.name ?? "someone").join(", ")}
    </p>
  );
}

export default function TaskBoard() {
  const [order, setOrder] = useField("board.order", Object.keys(FIRST), {
    label: "Tasks on the board",
    scope: "artifact",
  });
  const [draft, setDraft] = useField("new-task", "", { label: "New task" });
  const presence = usePresence();
  const me = presence.self?.name ?? "Me";
  const add = () => {
    const title = draft.trim();
    if (title === "") return;
    const id = `t-${Date.now().toString(36)}`;
    pending.set(id, { title, status: "todo", owner: "" });
    setOrder((list) => [...list, id]);
    setDraft("");
  };
  return (
    <Page width="wide" title={artifact.title} description={artifact.description}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <HereNow />
        <form
          className="flex w-full gap-2 sm:w-auto"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <Input
            aria-label="New task"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Add a task…"
            className="min-w-0 flex-1 sm:w-72"
          />
          <Button type="submit">Add</Button>
        </form>
      </div>
      {/* One list of cards, each placed in its status's column: on a phone the columns stack. */}
      <ul className="flex flex-col gap-3 md:grid md:grid-flow-row-dense md:grid-cols-3 md:items-start md:gap-x-6">
        {COLUMNS.map((column) => (
          <li
            key={column.id}
            aria-hidden="true"
            className={`${PLACE[column.id]} mt-4 text-sm font-semibold text-muted-foreground first:mt-0 md:row-start-1 md:mt-0`}
          >
            {column.title}
          </li>
        ))}
        {order.map((id) => (
          <TaskCard key={id} id={id} me={me} />
        ))}
      </ul>
    </Page>
  );
}
