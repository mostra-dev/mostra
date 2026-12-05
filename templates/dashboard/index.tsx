import { Figure, Figures, Page } from "@mostra/kit/layout";
import { defineArtifact, useField, useLive } from "@mostra/react";
import { useEffect, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

export const artifact = defineArtifact({
  title: "Support this week",
  description:
    "The queue, updated every minute. The priorities are shared: tick them off as they land, and I add new ones as I see them.",
  family: "dashboard",
  submission: { policy: "none" },
  kit: { theme: "arcata" },
});

interface Priority {
  readonly id: string;
  readonly title: string;
  readonly done: boolean;
}

const FIRST_PRIORITIES: readonly Priority[] = [
  { id: "p-refunds", title: "Answer the 9 refund tickets older than two days", done: false },
  { id: "p-macro", title: "Update the password-reset reply for the new flow", done: false },
];

/** The shared list: every viewer and the agent (`mostra state set`) write the same field. */
function Priorities() {
  const [priorities, setPriorities, meta] = useField("priorities", FIRST_PRIORITIES, {
    label: "Priorities",
    scope: "artifact",
  });
  // What this viewer is typing, kept as they type (their own field, not shared).
  const [draft, setDraft] = useField("new-priority", "", { label: "New priority" });
  const add = () => {
    const title = draft.trim();
    if (title === "") return;
    setPriorities((list) => [...list, { id: `p-${Date.now().toString(36)}`, title, done: false }]);
    setDraft("");
  };
  const who = meta.updatedBy;
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Priorities</CardTitle>
        <CardDescription aria-live="polite">
          {who
            ? `Last changed by ${who.self ? "you" : (who.name ?? who.kind)}`
            : "Shared with the team"}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {priorities.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing yet. Add the first one below.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {priorities.map((item) => (
              <li key={item.id} className="flex items-start gap-3 text-sm">
                <Checkbox
                  id={`priority-${item.id}`}
                  checked={item.done}
                  onCheckedChange={() =>
                    setPriorities((list) =>
                      list.map((p) => (p.id === item.id ? { ...p, done: !p.done } : p)),
                    )
                  }
                  className="mt-0.5"
                />
                <label
                  htmlFor={`priority-${item.id}`}
                  className={item.done ? "text-muted-foreground line-through" : ""}
                >
                  {item.title}
                </label>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <Input
            aria-label="New priority"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Add a priority…"
            className="min-w-0 flex-1"
          />
          <Button type="submit" variant="outline">
            Add
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * When the numbers last loaded, as people read it: "just now", "3 min ago". The time itself is in
 * `dateTime`; the words move on by themselves every minute, so a page left open stays true.
 */
function Freshness({ at }: { at: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  const words =
    minutes < 1
      ? "just now"
      : minutes < 60
        ? `${minutes} min ago`
        : `${Math.round(minutes / 60)} h ago`;
  return <time dateTime={at}>Updated {words}</time>;
}

export default function SupportDashboard() {
  const live = useLive("support");
  const data = live.data;
  return (
    <Page
      width="wide"
      title={artifact.title}
      description={artifact.description}
      meta={
        <span aria-live="polite">
          {live.error ? (
            "Couldn't refresh; showing the last good numbers."
          ) : live.at ? (
            <Freshness at={live.at} />
          ) : (
            "Loading…"
          )}
        </span>
      }
    >
      <Figures>
        <Figure
          label="Open tickets"
          value={data ? String(data.open) : "–"}
          change={data ? `${data.openChange > 0 ? "+" : ""}${data.openChange} since Monday` : ""}
          tone={data && data.openChange <= 0 ? "good" : "bad"}
        />
        <Figure
          label="First response"
          value={data ? `${data.firstResponseMinutes} min` : "–"}
          change="median, this week"
        />
        <Figure
          label="Satisfaction"
          value={data ? `${data.satisfaction}%` : "–"}
          change="of rated conversations"
        />
      </Figures>

      <div className="grid gap-(--stack-gap) lg:grid-cols-[1fr_22rem]">
        <Card>
          <CardHeader>
            <CardTitle>Opened and solved per day</CardTitle>
            <CardDescription>Solving more than opening shrinks the queue.</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {data ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={[...data.days]}
                  margin={{ top: 4, right: 8, bottom: 0, left: -20 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={12} />
                  <Tooltip />
                  <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    dataKey="opened"
                    name="Opened"
                    stroke="var(--chart-2)"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    dataKey="solved"
                    name="Solved"
                    stroke="var(--chart-1)"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full rounded-control bg-muted" />
            )}
          </CardContent>
        </Card>
        <Priorities />
      </div>
    </Page>
  );
}
