## This page's template: panel

A scorecard several named people fill in on their own: a candidate, a vendor, a pitch, a design. Each scores the same areas and gives a recommendation; the page counts how many have sent theirs, and shows the panel's recommendations once all are in.

1. Put what is being judged in the title and "The candidate" section, the real areas in `AREAS`, and the real options in `RECOMMENDATIONS`, with the same values in the manifest's `tally.choices`. Set the tally's `minTotal` to the panel's size, so no one sees how the others voted before everyone has.
2. Verify and publish, then name the panel and give each person their own link: `mostra roster add . ada@example.com --name "Ada Lovelace"`, one person each time (the name is what the page shows).
3. Wait for everyone: `mostra wait . --until submitted:all --timeout 1d`. Exit 5 means still waiting, with nothing lost; `mostra roster get .` shows who hasn't sent theirs yet.
4. Read every scorecard with `mostra results . --all`, and summarize where the panel agrees and where it doesn't.
