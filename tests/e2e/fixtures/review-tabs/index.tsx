import { Choice, Question, Questionnaire } from "@mostra/kit/questionnaire";
import { defineArtifact } from "@mostra/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const artifact = defineArtifact({
  title: "Rounds in tabs",
  kit: { theme: "studio" },
  submission: { policy: "once", scope: "per-viewer" },
});

/**
 * MT-09 (#250, #257): rounds of questions in the kit's tabs, which keep only the chosen panel in
 * the page. Each panel stands on a colour of its own, so a crop shows which tab it was taken in.
 */
function Round(props: { readonly id: string; readonly name: string; readonly colour: string }) {
  return (
    <div style={{ background: props.colour, padding: 24 }} data-testid={`${props.id}-panel`}>
      <Questionnaire id={props.id} title={props.name}>
        {[1, 2, 3].map((n) => (
          <Question key={n} id={`q${String(n)}`} title={`${props.name}, question ${String(n)}`}>
            <Choice value="yes">Yes</Choice>
            <Choice value="no">No</Choice>
          </Question>
        ))}
      </Questionnaire>
    </div>
  );
}

export default function Rounds() {
  return (
    <main style={{ padding: 24 }}>
      <p data-testid="note">
        The first round found the plan sound, and the second asks about the dates people can make.
      </p>
      <Tabs defaultValue="found">
        <TabsList>
          <TabsTrigger value="found">Found</TabsTrigger>
          <TabsTrigger value="r1">Round 1</TabsTrigger>
          <TabsTrigger value="r2">Round 2</TabsTrigger>
        </TabsList>
        <TabsContent value="found">
          <Round id="found" name="Found" colour="rgb(20, 160, 60)" />
        </TabsContent>
        <TabsContent value="r1">
          <Round id="r1" name="Round 1" colour="rgb(200, 30, 150)" />
        </TabsContent>
        <TabsContent value="r2">
          <Round id="r2" name="Round 2" colour="rgb(230, 140, 20)" />
        </TabsContent>
      </Tabs>
    </main>
  );
}
