---
title: Add a human approval step to an agent
description: Stop an agent before it acts, show a person what it will do on a page, and carry on only with their approval.
---

An agent about to send, spend, deploy or delete asks first: it publishes a page that shows exactly what it will do, waits for the person's answer, and acts on what comes back. The approval is a submission: a durable record of who approved which version of the page, made with a button Mostra draws outside the agent's code, so the page itself can't press it.

## The page

Start from the [proposal](/gallery/template-proposal) or [decision](/gallery/example-decision) page, or write one:

```tsx
import { Page } from "@mostra/kit/layout";
import { Choice, Question, Questionnaire, TextAnswer } from "@mostra/kit/questionnaire";
import { defineArtifact, useSubmitControl } from "@mostra/react";

export const artifact = defineArtifact({
  title: "Refund 3 orders: approve?",
  description: "Orders 8812, 8817 and 8830 arrived damaged. I'll refund €212.40 in total once you approve.",
  submission: { policy: "once" },
  kit: { theme: "studio" },
});

export default function Approval() {
  useSubmitControl({ label: "Send my answer", confirm: "Send your answer about the refunds?" });
  return (
    <Page title={artifact.title} description={artifact.description}>
      <Questionnaire id="approval" progress={false}>
        <Question id="decision" title="Refund all three?" label="Decision" required>
          <Choice value="approve">Approve all three</Choice>
          <Choice value="reject">Don't refund</Choice>
        </Question>
        <Question id="note" title="Anything to change?" label="Note">
          <TextAnswer multiline />
        </Question>
      </Questionnaire>
    </Page>
  );
}
```

`once` means one answer, after which the page is closed. `required` keeps the Submit button from sending until the decision is made.

## The agent's side

```sh
mostra verify ./refunds          # until it says pass
mostra publish ./refunds         # prints the private link
mostra wait ./refunds --until submitted --timeout 30m
mostra results ./refunds --format json
```

`wait` exits 0 when the person has answered and 5 when the time runs out. Nothing is lost on 5: wait again, or do other work and come back. `results` gives the answers by ID (`answers.approval.decision` is `"approve"` or `"reject"`), with the version and the person who sent them. Act only on `"approve"`.

Through MCP the same steps are `artifact_publish`, `artifact_wait` with `until: "submitted"` (call it again while it returns `still_waiting`), and `artifact_results`.

## When the person isn't at this computer

A local link opens only on the machine Mostra runs on. Send the page to a phone over your tailnet, through a public tunnel, or host it on a server so they can answer while your machine sleeps: [Share a page with someone outside](/how-to/share-outside).

## When the approval should do the work itself

If pressing approve must make something happen at once, even while the agent isn't waiting, put that work in a `"use server"` action the page runs with `useAction`, and keep the trusted Submit as the record: [server code](/guide/server).

**Building Mostra into your own product?** It embeds through the SDK or the Rust crate, and its open-source server runs on your own domain ([Self-hosting](/self-hosting)). To talk it through: [Talk to us, 20 minutes](https://cal.com/mirza-bicer).
