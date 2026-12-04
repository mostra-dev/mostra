import { Page } from "@mostra/kit/layout";
import {
  Choice,
  Other,
  Question,
  Questionnaire,
  Rank,
  Scale,
  Section,
  TextAnswer,
} from "@mostra/kit/questionnaire";
import { defineArtifact, useSubmitControl } from "@mostra/react";

export const artifact = defineArtifact({
  title: "Your first two weeks: how did it go?",
  description:
    "Six questions, about three minutes. Your answers shape how we welcome the next three people who join in April.",
  family: "questionnaire",
  submission: { policy: "once", scope: "per-artifact" },
  kit: { theme: "studio" },
});

export default function OnboardingQuestionnaire() {
  useSubmitControl({ label: "Send my answers" });
  return (
    <Page>
      <Questionnaire id="onboarding" title={artifact.title} description={artifact.description}>
        <Section title="Getting started">
          <Question
            id="ready"
            title="On your first morning, did you have what you needed to start?"
            label="Ready on day one"
            required
          >
            <Choice value="all">Everything: laptop, accounts and a first task</Choice>
            <Choice value="most">Most of it, with a gap or two</Choice>
            <Choice value="little">Not much: I spent the day waiting</Choice>
          </Question>
          <Question
            id="clarity"
            title="How clear was what was expected of you in the first two weeks?"
            label="Clarity of expectations"
            required
            comments
          >
            <Scale min={1} max={5} labels={["Not clear at all", "Completely clear"]} />
          </Question>
        </Section>

        <Section title="People and help">
          <Question
            id="helped"
            title="Who helped you most?"
            description="Pick any that apply."
            label="Most helpful"
            multiple
          >
            <Choice value="buddy">My onboarding buddy</Choice>
            <Choice value="manager">My manager</Choice>
            <Choice value="team">Others on my team</Choice>
            <Choice value="docs">The handbook and docs</Choice>
            <Other />
          </Question>
          <Question
            id="order"
            title="Put these in the order that mattered most to you"
            label="What mattered most"
          >
            <Rank
              items={[
                "Meeting the team",
                "A first task I could finish",
                "Knowing how we plan work",
                "Setting up my tools",
              ]}
            />
          </Question>
        </Section>

        <Section title="Looking back">
          <Question
            id="recommend"
            title="Would you tell a friend that joining here is a good experience?"
            label="Would recommend"
            required
          >
            <Scale min={0} max={10} labels={["Not at all", "Without hesitation"]} />
          </Question>
          <Question id="change" title="What is the one thing we should change?" label="One change">
            <TextAnswer multiline placeholder="The more specific, the more useful" />
          </Question>
        </Section>
      </Questionnaire>
    </Page>
  );
}
