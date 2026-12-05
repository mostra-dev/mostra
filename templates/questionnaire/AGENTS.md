## This page's template: questionnaire

Questions for one person: choices, scales, a ranking and free text, in sections, built on `@mostra/kit/questionnaire`. Every answer is the field `onboarding.<question id>`, and results name each answer by the words the person saw.

1. Rewrite the title, the description (how many questions and how long they take) and the questions for the real purpose. Mark the ones you can't act without as `required`.
2. Verify, publish, give the person the link, then `mostra wait . --until submitted` and `mostra results .`.

For one submission from each of several people, use `submission: { policy: "once", scope: "per-viewer" }` and name them with `mostra roster add`; the `date-poll` and `panel` templates show that. For a second round, publish a new artifact that links to this one (`links: [{ rel: "round-of", artifact: "<this artifact's id>" }]`).
