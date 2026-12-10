import { defineArtifact } from "@mostra/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const artifact = defineArtifact({
  title: "Rounds that grow",
  kit: { theme: "studio" },
});

/**
 * MT-12 (D194 item 3): a page whose next version adds a tab before the commented one and a
 * component above the commented paragraph. A comment on words in "Round 1" keeps its pin on those
 * words in the version published after.
 */
const ADDED = false;

export default function Rounds() {
  return (
    <main style={{ padding: 24 }}>
      <p>The plan has two rounds of questions, then a summary of what people said.</p>
      <Tabs defaultValue="found">
        <TabsList>
          <TabsTrigger value="found">Found</TabsTrigger>
          {ADDED ? <TabsTrigger value="preface">Preface</TabsTrigger> : null}
          <TabsTrigger value="r1">Round 1</TabsTrigger>
          <TabsTrigger value="r2">Round 2</TabsTrigger>
        </TabsList>
        <TabsContent value="found">
          <p>The first round found the plan sound, and the budget holds.</p>
        </TabsContent>
        {ADDED ? (
          <TabsContent value="preface">
            <p>Before the rounds: who was asked, and when.</p>
          </TabsContent>
        ) : null}
        <TabsContent value="r1">
          {ADDED ? (
            <aside style={{ padding: 16, marginBottom: 16, border: "1px solid" }}>
              <strong>New since the last version.</strong> The venue is confirmed, and the
              rooms are booked for both days.
            </aside>
          ) : null}
          <p data-testid="asked">
            The second round asks about the dates people can make, and whether the venue suits
            everyone travelling from the coast.
          </p>
        </TabsContent>
        <TabsContent value="r2">
          <p>The third round is for the summary only.</p>
        </TabsContent>
      </Tabs>
    </main>
  );
}
