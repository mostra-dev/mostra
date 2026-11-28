/**
 * Long-lived pages (LL-06, D63, J11 and J12): a page people keep open for days, which never
 * submits, whose shared state the agent and every viewer write, and which grows new versions
 * without losing that state; and a team's board, where several named people and the agent edit
 * one document, each change attributed and no edit silently overwritten.
 */
import { TASKS, TASKS_V2 } from "../fixtures.ts";
import { check, type Scenario, same } from "../scenario.ts";

interface Field {
  readonly value: unknown;
  readonly updatedBy?: { readonly kind: string; readonly name?: string };
}

interface StateRead {
  readonly revision: string;
  readonly fields: Readonly<Record<string, Field>>;
}

/** J11: a personal dashboard, all week. */
export const dashboard: Scenario = {
  id: "long-lived.dashboard",
  title:
    "J11: under policy none the agent keeps the page's shared state up to date and a viewer ticks it off; the page takes no submission; a new version keeps the state; a host filtering for state.changed hears exactly the changes",
  covers: ["HO-05", "LL-06", "LL-01", "LL-02", "LL-03"],
  async run(context) {
    await context.start();
    const v1 = await context.published(TASKS, { policy: { policy: "none" } });
    const artifact = { artifactId: v1.artifactId };
    // The agent sets today's priorities; a wait for them, after the publish, is satisfied.
    const set = await context.host.call<{ revision: string }>("state/patch", {
      artifact,
      ops: [{ id: "priorities", value: ["Close the refund backlog", "Call Northwind"] }],
      mutationId: "mut_01JB8Z3QF6S7W3N8D5K2C4VA01",
      as: "host",
    });
    const heard = await context.host.call<{ status: string }>("wait", {
      artifact,
      until: "state:priorities",
      timeoutMs: 10_000,
    });
    same(heard.status, "satisfied", "a wait for the priorities the agent set");
    // A viewer ticks one off on the current revision.
    const viewer = await context.viewer(v1.artifactId);
    const ticked = await viewer.write(
      { priorities: ["Call Northwind"] },
      { scope: "artifact", baseRevision: set.revision },
    );
    same(ticked.status, 200, "a viewer's write to the shared state");
    same(ticked.json<{ conflicts: unknown[] }>().conflicts, [], "a write on the current revision");
    // The page never submits, on whichever channel the host allows.
    const revision = ticked.json<{ revision: string }>().revision;
    const submit = viewer.ticket.submitChannels.includes("artifact")
      ? await viewer.submit(revision)
      : await viewer.shellSubmit(revision);
    check(submit.status >= 400, `a submit under none answered ${submit.status}`);
    same(
      submit.json<{ code?: string }>().code,
      "MOSTRA_SUBMIT_POLICY_NONE",
      "a submit's code under none",
    );
    // A new version: the state is the artifact's, so it carries over, and the new version's
    // viewers write it on its current revision.
    context.rewrite(v1.dir, TASKS_V2);
    const v2 = await context.publish(v1.dir);
    same(v2.version, 2, "the dashboard's second version");
    const after = await context.host.call<StateRead>("state/get", { artifact });
    same(after.fields["priorities"]?.value, ["Call Northwind"], "the shared state after v2");
    const later = await context.viewer(v1.artifactId);
    const again = await later.write(
      { priorities: [] },
      { scope: "artifact", baseRevision: after.revision },
    );
    same(again.json<{ conflicts: unknown[] }>().conflicts, [], "a write from the new version");
    // A host that wakes its agent only for state changes hears exactly them, in order.
    const changed = await context.events({ artifacts: [v1.artifactId], types: ["state.changed"] });
    same(changed.events.length, 3, "state.changed events: the agent's, then two viewers'");
    check(
      changed.events.every((event) => event.type === "state.changed"),
      "the filter let another type through",
    );
  },
};

/** J12: a team task manager. */
export const tasks: Scenario = {
  id: "long-lived.tasks",
  title:
    "J12: two named people and the agent edit one board; edits to different tasks both apply, an edit to a task someone changed since is a conflict that keeps their value, and every change names who made it",
  covers: ["HO-05", "LL-06", "LL-02", "IN-06"],
  async run(context) {
    await context.start();
    const receipt = await context.published(TASKS, { policy: { policy: "none" } });
    const artifact = { artifactId: receipt.artifactId };
    const ada = await context.viewer(receipt.artifactId, {
      link: { viewer: { ref: "ada@example.com", name: "Ada Lovelace" } },
    });
    const grace = await context.viewer(receipt.artifactId, {
      link: { viewer: { ref: "grace@example.com", name: "Grace Hopper" } },
    });
    // Different tasks, both from the same starting revision: both apply.
    const first = await ada.write(
      { "tasks.venue": { title: "Book the venue", status: "doing" } },
      { scope: "artifact", baseRevision: "0" },
    );
    same(first.json<{ conflicts: unknown[] }>().conflicts, [], "Ada's edit");
    const second = await grace.write(
      { "tasks.agenda": { title: "Draft the agenda", status: "done" } },
      { scope: "artifact", baseRevision: "0" },
    );
    same(second.json<{ conflicts: unknown[] }>().conflicts, [], "Grace's edit of another task");
    // The same task, changed since Grace's base: a conflict, and Ada's value stays.
    const clash = await grace.write(
      { "tasks.venue": { title: "Book the venue", status: "done" } },
      { scope: "artifact", baseRevision: "0" },
    );
    same(
      clash.json<{ conflicts: { id: string }[] }>().conflicts.map((conflict) => conflict.id),
      ["tasks.venue"],
      "Grace's edit of the task Ada changed",
    );
    // The agent posts its own update.
    const board = await context.host.call<StateRead>("state/get", { artifact });
    await context.host.call("state/patch", {
      artifact,
      ops: [
        { id: "tasks.agenda", value: { title: "Draft the agenda", status: "done", note: "Sent" } },
      ],
      baseRevision: board.revision,
      mutationId: "mut_01JB8Z3QF6S7W3N8D5K2C4VA02",
      as: "host",
    });
    const final = await context.host.call<StateRead>("state/get", { artifact });
    same(
      (final.fields["tasks.venue"]?.value as { status?: string } | undefined)?.status,
      "doing",
      "the venue task, as Ada left it",
    );
    same(final.fields["tasks.venue"]?.updatedBy?.kind, "viewer", "who changed the venue task");
    same(final.fields["tasks.venue"]?.updatedBy?.name, "Ada Lovelace", "its author's name");
    same(final.fields["tasks.agenda"]?.updatedBy?.kind, "host", "who changed the agenda task last");
    const changed = await context.events({
      artifacts: [receipt.artifactId],
      types: ["state.changed"],
    });
    same(changed.events.length, 3, "state.changed events: Ada's, Grace's, the agent's");
  },
};

export const LONG_LIVED_SCENARIOS: readonly Scenario[] = [dashboard, tasks];
