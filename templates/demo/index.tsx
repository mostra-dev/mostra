import { WebDemo } from "@mostra/kit/demo";
import { Page } from "@mostra/kit/layout";
import { Choice, Question, Questionnaire, TextAnswer } from "@mostra/kit/questionnaire";
import { defineArtifact, useSubmitControl } from "@mostra/react";

export const artifact = defineArtifact({
  title: "The new checkout: try it on a phone",
  description:
    "This is the real checkout, built from the branch. Go through it once as a customer would, then tell me whether it's ready for 10% of shoppers.",
  family: "demo",
  submission: { policy: "once", scope: "per-artifact" },
  demos: {
    checkout: { source: "app", build: ["node", "build.mjs"], output: "dist", routing: "hash" },
  },
  kit: { theme: "studio" },
});

export default function CheckoutDemo() {
  useSubmitControl({ label: "Send my verdict" });
  return (
    <Page width="wide" title={artifact.title} description={artifact.description}>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-(--stack-gap) lg:grid-cols-[minmax(0,26rem)_1fr]">
        <WebDemo demo="checkout" device="iphone-15" />
        <Questionnaire id="verdict" progress={false}>
          <Question
            id="ready"
            title="Is it ready for 10% of shoppers?"
            label="Ready to ship"
            required
          >
            <Choice value="ship">Yes, ship it to 10%</Choice>
            <Choice value="changes">Yes, after small changes</Choice>
            <Choice value="wait">Not yet</Choice>
          </Question>
          <Question
            id="notes"
            title="What did you trip over?"
            description="Pin a comment on the demo itself for anything you can point at."
            label="Notes"
          >
            <TextAnswer
              multiline
              placeholder="For example: the total moved when I typed the address"
            />
          </Question>
        </Questionnaire>
      </div>
    </Page>
  );
}
