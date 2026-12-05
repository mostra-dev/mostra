import { ActionButton } from "@mostra/kit/action";
import { Page, Section } from "@mostra/kit/layout";
import { Choice, Question, Questionnaire, TextAnswer } from "@mostra/kit/questionnaire";
import { defineArtifact, useAction, useField, useSubmitControl } from "@mostra/react";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requestKickoff } from "./actions.ts";

export const artifact = defineArtifact({
  title: "Proposal: a faster onboarding for Northwind",
  description:
    "What we propose to build for Northwind's new customers, what it costs and when it lands. Choose a package and approve it here; the approval comes straight back to us.",
  family: "proposal",
  submission: { policy: "once", scope: "per-artifact" },
  hosted: {
    actions: "link",
    offline: { actions: "queue", limit: "72h" },
  },
  kit: { theme: "studio" },
});

const PHASES = [
  {
    id: "discovery",
    name: "Discovery",
    weeks: "Weeks 1–2",
    what: "Interviews with 8 new customers; funnel data",
  },
  {
    id: "design",
    name: "Design",
    weeks: "Weeks 3–5",
    what: "The new first-run flow, tested with 5 people",
  },
  {
    id: "build",
    name: "Build",
    weeks: "Weeks 6–9",
    what: "Shipped behind a flag to 10% of sign-ups",
  },
  {
    id: "rollout",
    name: "Rollout",
    weeks: "Week 10",
    what: "Everyone, with the old flow kept for 30 days",
  },
] as const;

const PACKAGES = [
  {
    id: "essential",
    name: "Essential",
    price: 38_400,
    summary: "Discovery, design and build of the first-run flow.",
  },
  {
    id: "complete",
    name: "Complete",
    price: 52_800,
    summary:
      "Essential, plus the help centre's onboarding articles and three months of measurement.",
    recommended: "Pays for itself if activation rises 4 points",
  },
] as const;

const SLOTS = ["Mon 10 March, 10:00", "Tue 11 March, 14:00", "Wed 12 March, 09:30"] as const;

const euros = new Intl.NumberFormat("en-IE", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});

/** The kickoff call: a real action, run on the machine that shared the page. */
function Kickoff() {
  const [slot, setSlot] = useField("kickoff.slot", SLOTS[0] as string, {
    label: "Kickoff slot",
    options: SLOTS.map((value) => ({ value, label: value })),
  });
  const request = useAction(requestKickoff, { key: `kickoff-${slot}` });
  return (
    <Section title="Book the kickoff">
      <p className="text-pretty text-muted-foreground">
        Pick a slot and we'll send the invitation. You can do this before or after you approve.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label className="grid gap-1 text-sm">
          <span>Slot</span>
          <select
            className="h-11 rounded-control border border-input bg-background px-3 text-base"
            value={slot}
            onChange={(event) => setSlot(event.target.value)}
          >
            {SLOTS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <ActionButton action={request} args={[slot]} className="mt-5 h-11">
          {request.status === "succeeded" ? "Requested" : "Ask for this slot"}
        </ActionButton>
        <span className="mt-5 text-sm text-muted-foreground" aria-live="polite">
          {request.status === "waiting"
            ? "We'll send it as soon as we're back online."
            : request.status === "succeeded"
              ? "The invitation is on its way."
              : request.status === "failed"
                ? "That didn't go through. Try again, or reply to our email."
                : ""}
        </span>
      </div>
    </Section>
  );
}

export default function Proposal() {
  useSubmitControl({
    label: "Approve the proposal",
    confirm: "Approve this proposal for Northwind? We start on the kickoff date.",
  });
  return (
    <Page title={artifact.title} description={artifact.description}>
      <Section title="The problem">
        <p className="max-w-prose text-pretty">
          4 in 10 of Northwind's new customers never finish setting up their first workspace, and
          most of them leave in the first week. The current flow asks for eleven things before it
          shows anything useful.
        </p>
      </Section>

      <Section title="The plan">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Phase</TableHead>
              <TableHead>When</TableHead>
              <TableHead>What you get</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {PHASES.map((phase) => (
              <TableRow key={phase.id} data-review-id={`plan.${phase.id}`}>
                <TableCell className="font-medium">{phase.name}</TableCell>
                <TableCell className="whitespace-nowrap">{phase.weeks}</TableCell>
                <TableCell className="whitespace-normal">{phase.what}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={2}>Total</TableCell>
              <TableCell>10 weeks from the kickoff</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </Section>

      <Questionnaire id="approval" progress={false}>
        <Question id="package" title="Which package?" label="Package" required>
          {PACKAGES.map((option) => (
            <Choice
              key={option.id}
              value={option.id}
              description={option.summary}
              meta={euros.format(option.price)}
              {...("recommended" in option ? { recommended: option.recommended } : {})}
            >
              {option.name}
            </Choice>
          ))}
        </Question>
        <Question id="approver" title="Your name and role" label="Approved by" required>
          <TextAnswer placeholder="For example: Dana Reyes, Head of Product" />
        </Question>
        <Question id="changes" title="Anything to change first?" label="Changes">
          <TextAnswer multiline placeholder="Optional. We'll confirm any change before we start." />
        </Question>
      </Questionnaire>

      <Kickoff />
    </Page>
  );
}
