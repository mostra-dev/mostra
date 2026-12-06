## This page's template: date-poll

A team form. Several named people each mark which dates work for them and pick a favourite; their favourites are counted on the page as answers arrive, and you wait until everyone has answered.

1. Put the real dates in `DATES`, and the same IDs in the manifest's `tally.choices`. Once anyone has answered, keep each date's `id`: answers carry over by it.
2. Verify and publish, then name the people and give each their own link: `mostra roster add . ada@example.com --name "Ada Lovelace"`, one person each time (the name is what the page shows). One link is one person. The favourites count shows once `minTotal` people have answered (3 here): set it to the group's size.
3. Wait for everyone: `mostra wait . --until submitted:all --timeout 1h`. Exit 5 means still waiting, with nothing lost.
4. Read every answer with `mostra results . --all`, pick the date, and tell the people.

`team: { visibility: "names" }` shows each person who has answered; `"counts"` shows only the numbers, `"private"` nothing of the others.
