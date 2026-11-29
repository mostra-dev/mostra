import { Page, Section } from "@mostra/kit/layout";
import { Choice, Question, Questionnaire, TextAnswer } from "@mostra/kit/questionnaire";
import { defineArtifact, useField, useLive, useRespondents, useSubmitControl } from "@mostra/react";
import { Badge } from "@/components/ui/badge";

export const artifact = defineArtifact({
  title: "Team offsite: pick a date",
  description:
    "Five dates in March work for the venue. Mark each one for yourself, then pick your favourite. I book the date most of us can make on Friday.",
  family: "questionnaire",
  submission: { policy: "once", scope: "per-viewer" },
  team: { visibility: "names" },
  tally: [
    {
      field: "poll.best",
      choices: ["mar-05", "mar-06", "mar-12", "mar-13", "mar-19"],
      minTotal: 3,
    },
  ],
  kit: { theme: "arcata" },
});

const DATES = [
  { id: "mar-05", day: "Thu", date: "5 March", note: "Venue's terrace is free" },
  { id: "mar-06", day: "Fri", date: "6 March", note: "Right after the sprint review" },
  { id: "mar-12", day: "Thu", date: "12 March", note: "" },
  { id: "mar-13", day: "Fri", date: "13 March", note: "Two of us travel back that evening" },
  { id: "mar-19", day: "Thu", date: "19 March", note: "Last date the venue holds for us" },
] as const;

const ANSWERS = [
  { value: "yes", label: "Works" },
  { value: "maybe", label: "If need be" },
  { value: "no", label: "Can't" },
] as const;

type Availability = "" | (typeof ANSWERS)[number]["value"];

/** One date, and whether it works for this person: a field per date, keyed by the date's own ID. */
function DateRow({ date }: { date: (typeof DATES)[number] }) {
  const [answer, setAnswer] = useField<Availability>(`dates.${date.id}`, "", {
    label: `${date.day} ${date.date}`,
    options: ANSWERS.map(({ value, label }) => ({ value, label })),
  });
  return (
    <fieldset className="grid gap-3 border-b border-border py-4 last:border-b-0 sm:grid-cols-[1fr_auto] sm:items-center">
      <legend className="sr-only">
        {date.day} {date.date}
      </legend>
      <div aria-hidden="true">
        <p className="font-heading text-lg">
          {date.day} {date.date}
        </p>
        {date.note && <p className="text-sm text-muted-foreground">{date.note}</p>}
      </div>
      <div className="flex gap-2">
        {ANSWERS.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 cursor-pointer items-center rounded-button border border-input px-4 text-sm transition-colors hover:bg-muted has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              className="sr-only"
              name={`dates.${date.id}`}
              value={option.value}
              checked={answer === option.value}
              onChange={() => setAnswer(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Who is expected and where each stands: names, as the manifest's visibility allows. */
function WhoAnswered() {
  const roster = useRespondents();
  if (roster.status !== "ready" || !roster.counts || roster.counts.total === 0) return null;
  const { counts } = roster;
  return (
    <Section title={`${counts.submitted} of ${counts.total} have answered`}>
      <ul className="flex flex-wrap gap-2" aria-live="polite">
        {roster.respondents.map((person) => (
          <li key={person.key}>
            <Badge variant={person.status === "submitted" ? "success" : "outline"}>
              {person.self ? "You" : (person.name ?? "Someone")}
              {person.status === "submitted"
                ? " · answered"
                : person.status === "drafting"
                  ? " · answering"
                  : ""}
            </Badge>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** The favourites so far, counted as each answer arrives; shown from three answers on. */
function Favourites() {
  const tally = useLive("$tally/poll.best");
  const counts = tally.data?.counts as Record<string, number> | undefined;
  if (!counts) return null;
  const top = Math.max(1, ...Object.values(counts));
  return (
    <Section title="Favourites so far">
      <ul className="grid gap-2" aria-live="polite">
        {DATES.map((date) => {
          const count = counts[date.id] ?? 0;
          return (
            <li key={date.id} className="grid grid-cols-[7rem_1fr_2rem] items-center gap-3 text-sm">
              <span>
                {date.day} {date.date}
              </span>
              <span className="h-2 rounded-full bg-muted">
                <span
                  className="block h-2 rounded-full bg-primary"
                  style={{ width: `${(count / top) * 100}%` }}
                />
              </span>
              <span className="text-right tabular-nums">{count}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export default function DatePoll() {
  useSubmitControl({ label: "Send my dates" });
  return (
    <Page title={artifact.title} description={artifact.description}>
      <WhoAnswered />
      <Section title="Which dates work for you?">
        <div>
          {DATES.map((date) => (
            <DateRow key={date.id} date={date} />
          ))}
        </div>
      </Section>
      <Questionnaire id="poll" progress={false}>
        <Question id="best" title="Which one would you pick?" label="Favourite date" required>
          {DATES.map((date) => (
            <Choice key={date.id} value={date.id}>
              {`${date.day} ${date.date}`}
            </Choice>
          ))}
        </Question>
        <Question id="notes" title="Anything I should know?" label="Notes">
          <TextAnswer placeholder="For example: I can only stay until 16:00 on Fridays" />
        </Question>
      </Questionnaire>
      <Favourites />
    </Page>
  );
}
