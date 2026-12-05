## This page's template: review

Candidates side by side: the person compares them, pins comments on anything they see, and chooses one with Mostra's trusted Choose button. The choice is the field `review.sidebar.choice`.

1. Replace the three candidates with the real ones: components you built, screenshots in `public/`, or your project's own front end as a demo (`mostra docs guide/demos`). Give each `Candidate` a stable `id` and a short `label`; the button reads "Choose Grouped".
2. Mark the parts people will talk about with `data-review-id`, so a comment on them names that ID.
3. Verify, publish, give the person the link, then `mostra wait . --until submitted`.
4. Read the choice with `mostra results .`, and every comment with a picture of its place with `mostra review export . --out ./review`. Open the crops before you change anything.

`layout="compare"` shows two to four side by side with a pixel Difference view; `"gallery"` shows every candidate in a grid; `"focus"` one at a time.
