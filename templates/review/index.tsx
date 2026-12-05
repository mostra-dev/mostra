import { Page } from "@mostra/kit/layout";
import { Candidate, ReviewSet } from "@mostra/kit/review";
import { defineArtifact, useField, useSubmitControl } from "@mostra/react";
import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const artifact = defineArtifact({
  title: "Sidebar redesign: which one ships?",
  description:
    "Three directions for the app's sidebar, built from the same content. Compare them, pin a comment on anything you'd change, and choose one.",
  family: "review",
  submission: { policy: "once", scope: "per-artifact" },
  kit: { theme: "studio" },
});

const PROJECTS = ["Atlas migration", "Billing v3", "Mobile onboarding"] as const;
const VIEWS = [
  { id: "inbox", label: "Inbox", count: 12 },
  { id: "my-issues", label: "My issues", count: 4 },
  { id: "reviews", label: "Reviews", count: 2 },
  { id: "roadmap", label: "Roadmap" },
] as const;

/** A frame the size of the app's window, so each candidate is seen as it would ship. */
function AppWindow({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-96 overflow-hidden rounded-card border border-border bg-background text-sm">
      {children}
      <div className="flex-1 bg-muted/40 p-5" aria-hidden="true">
        <div className="h-4 w-40 rounded bg-muted" />
        <div className="mt-4 grid gap-2">
          <div className="h-3 w-full rounded bg-muted" />
          <div className="h-3 w-5/6 rounded bg-muted" />
          <div className="h-3 w-2/3 rounded bg-muted" />
        </div>
      </div>
    </div>
  );
}

function Dense() {
  return (
    <AppWindow>
      <nav aria-label="Dense sidebar" className="w-48 border-r border-border p-2 text-xs">
        <p data-review-id="dense.workspace" className="px-2 py-1 font-semibold">
          Fieldnote
        </p>
        <ul className="mt-1">
          {VIEWS.map((view) => (
            <li key={view.id} className="flex justify-between rounded px-2 py-1 hover:bg-muted">
              <span>{view.label}</span>
              {"count" in view && (
                <span className="tabular-nums text-muted-foreground">{view.count}</span>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-3 px-2 text-muted-foreground">Projects</p>
        <ul>
          {PROJECTS.map((project) => (
            <li key={project} className="truncate rounded px-2 py-1 hover:bg-muted">
              {project}
            </li>
          ))}
        </ul>
      </nav>
    </AppWindow>
  );
}

function Grouped() {
  return (
    <AppWindow>
      <nav aria-label="Grouped sidebar" className="w-56 border-r border-border p-3">
        <p data-review-id="grouped.workspace" className="px-2 pb-3 font-heading text-base">
          Fieldnote
        </p>
        <div className="rounded-control bg-muted p-1">
          {VIEWS.slice(0, 3).map((view) => (
            <div
              key={view.id}
              className="flex items-center justify-between rounded-control px-2 py-1.5 first:bg-background"
            >
              <span>{view.label}</span>
              {"count" in view && (
                <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular-nums">
                  {view.count}
                </span>
              )}
            </div>
          ))}
        </div>
        <p className="mt-4 px-2 text-xs text-muted-foreground">Projects</p>
        <ul className="mt-1">
          {PROJECTS.map((project) => (
            <li key={project} className="truncate px-2 py-1.5">
              {project}
            </li>
          ))}
        </ul>
      </nav>
    </AppWindow>
  );
}

function Rail() {
  return (
    <AppWindow>
      <nav
        aria-label="Rail sidebar"
        className="flex w-16 flex-col items-center gap-3 border-r border-border py-3"
      >
        <span
          data-review-id="rail.workspace"
          className="grid size-9 place-items-center rounded-control bg-primary font-semibold text-primary-foreground"
        >
          F
        </span>
        {VIEWS.map((view) => (
          <span
            key={view.id}
            title={view.label}
            className="relative grid size-9 place-items-center rounded-control text-xs hover:bg-muted"
          >
            {view.label.slice(0, 2)}
            {"count" in view && (
              <span className="absolute -right-1 -top-1 size-2 rounded-full bg-primary" />
            )}
          </span>
        ))}
      </nav>
    </AppWindow>
  );
}

export default function SidebarReview() {
  useSubmitControl({ label: "Send my choice" });
  const [why, setWhy] = useField("why", "", { label: "Why this one" });
  return (
    <Page width="wide" title={artifact.title} description={artifact.description}>
      <ReviewSet id="sidebar" layout="compare" choose>
        <Candidate id="dense" label="Dense">
          <Dense />
        </Candidate>
        <Candidate id="grouped" label="Grouped">
          <Grouped />
        </Candidate>
        <Candidate id="rail" label="Rail">
          <Rail />
        </Candidate>
      </ReviewSet>
      <div className="grid max-w-prose gap-2">
        <Label htmlFor="why">Why this one? What would you change before it ships?</Label>
        <Textarea
          id="why"
          value={why}
          onChange={(event) => setWhy(event.target.value)}
          placeholder="Optional. For example: Grouped, but keep the counts as plain numbers"
        />
      </div>
    </Page>
  );
}
