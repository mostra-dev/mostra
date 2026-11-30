import { Figure, Figures, Page, Section } from "@mostra/kit/layout";
import { Choice, Question, Questionnaire, Scale, TextAnswer } from "@mostra/kit/questionnaire";
import { defineArtifact, useLive, useRespondents, useSubmitControl } from "@mostra/react";
import { Progress } from "@/components/ui/progress";

export const artifact = defineArtifact({
  title: "Panel scorecard: Maya Okafor",
  description:
    "You met Maya in the final round. Score her on the four areas before you talk to anyone else on the panel; I collect the scorecards and we decide on Thursday.",
  family: "review",
  submission: { policy: "once", scope: "per-viewer" },
  team: { visibility: "counts" },
  tally: [
    {
      field: "scorecard.recommendation",
      choices: ["strong-yes", "yes", "no", "strong-no"],
      minTotal: 4,
      batch: 4,
    },
  ],
  kit: { theme: "studio" },
});

const AREAS = [
  {
    id: "craft",
    title: "Craft",
    description:
      "Quality of the portfolio and the take-home: detail, interaction, visual judgement.",
  },
  {
    id: "product",
    title: "Product thinking",
    description: "Frames the problem before the solution; uses evidence; knows what to cut.",
  },
  {
    id: "collaboration",
    title: "Collaboration",
    description: "How she worked with the engineer and the PM in the pairing session.",
  },
  {
    id: "communication",
    title: "Communication",
    description: "Clear in the presentation; answers the question that was asked.",
  },
] as const;

const RECOMMENDATIONS = [
  { value: "strong-yes", label: "Strong yes" },
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "strong-no", label: "Strong no" },
] as const;

/** How many of the panel have sent their scorecard, as the manifest's visibility allows. */
function PanelProgress() {
  const roster = useRespondents();
  const counts = roster.counts;
  if (roster.status !== "ready" || !counts || counts.total === 0) return null;
  return (
    <div className="grid gap-2" aria-live="polite">
      <p className="text-sm">
        <span className="font-medium tabular-nums">
          {counts.submitted} of {counts.total}
        </span>{" "}
        {roster.complete ? "scorecards are in. Thank you." : "panelists have sent their scorecard"}
      </p>
      <Progress value={(counts.submitted / counts.total) * 100} aria-label="Scorecards sent" />
    </div>
  );
}

/** The panel's recommendations, shown once every scorecard is in (the tally's `minTotal`). */
function PanelVerdict() {
  const tally = useLive("$tally/scorecard.recommendation");
  const counts = tally.data?.counts as Record<string, number> | undefined;
  if (!counts) return null;
  return (
    <Section title="The panel's recommendations">
      <Figures>
        {RECOMMENDATIONS.map((option) => (
          <Figure
            key={option.value}
            label={option.label}
            value={String(counts[option.value] ?? 0)}
          />
        ))}
      </Figures>
    </Section>
  );
}

export default function PanelScorecard() {
  useSubmitControl({
    label: "Send my scorecard",
    confirm: "Send your scorecard? You can't change it afterwards.",
  });
  return (
    <Page title={artifact.title} description={artifact.description}>
      <PanelProgress />
      <Section title="The candidate">
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-muted-foreground">Role</dt>
            <dd>Senior product designer, Payments</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Rounds</dt>
            <dd>Portfolio, take-home, pairing, panel</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Decision</dt>
            <dd>Thursday 14 March</dd>
          </div>
        </dl>
      </Section>
      <Questionnaire id="scorecard" progress={false}>
        {AREAS.map((area) => (
          <Question
            key={area.id}
            id={area.id}
            title={area.title}
            description={area.description}
            label={area.title}
            required
            comments
          >
            <Scale min={1} max={4} labels={["Below the bar", "Well above the bar"]} />
          </Question>
        ))}
        <Question
          id="recommendation"
          title="Should we make an offer?"
          label="Recommendation"
          required
        >
          {RECOMMENDATIONS.map((option) => (
            <Choice key={option.value} value={option.value}>
              {option.label}
            </Choice>
          ))}
        </Question>
        <Question
          id="evidence"
          title="What did you see that the others might not have?"
          label="Evidence"
        >
          <TextAnswer
            multiline
            placeholder="Specific moments from your session: what she said, did or asked"
          />
        </Question>
      </Questionnaire>
      <PanelVerdict />
    </Page>
  );
}
