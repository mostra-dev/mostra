import { defineArtifact, useField, useLive, useSubmitControl } from "@mostra/react";
import "./styles.css";

export const artifact = defineArtifact({
  title: "Studio open evening: are you coming?",
  description:
    "Thursday 12 March, from 18:30 at the studio. Tell us if you're coming so we get the food right.",
  family: "questionnaire",
  submission: { policy: "once", scope: "per-viewer" },
  tally: [{ field: "rsvp.coming", choices: ["yes", "maybe", "no"], minTotal: 5 }],
  kit: { theme: "none" },
});

const ANSWERS = [
  { value: "yes", label: "Yes" },
  { value: "maybe", label: "Maybe" },
  { value: "no", label: "Can't" },
] as const;

/** How many have said yes, once five people have answered. */
function Coming() {
  const tally = useLive("$tally/rsvp.coming");
  const yes = tally.data?.counts?.["yes"];
  if (yes === undefined) return null;
  return (
    <p className="count" aria-live="polite">
      <strong>{yes}</strong> coming so far
    </p>
  );
}

export default function Invitation() {
  useSubmitControl({ label: "Send my reply" });
  const [coming, setComing] = useField("rsvp.coming", "", {
    label: "Coming",
    required: true,
    options: ANSWERS.map(({ value, label }) => ({ value, label })),
  });
  const [name, setName] = useField("rsvp.name", "", { label: "Name", required: true });
  const [food, setFood] = useField("rsvp.food", "", { label: "Food we should know about" });
  return (
    <main className="invite">
      <section className="poster" aria-labelledby="invite-title">
        <p className="kicker">Fieldnote studio · open evening</p>
        <p className="date" aria-hidden="true">
          12<span>.</span>03
        </p>
        <div>
          <h1 id="invite-title" className="title">
            Come and see what we made this winter
          </h1>
        </div>
        <dl className="facts">
          <div>
            <dt>When</dt>
            <dd>Thu 12 March, 18:30</dd>
          </div>
          <div>
            <dt>Where</dt>
            <dd>Hallstraße 4, Berlin</dd>
          </div>
          <div>
            <dt>Bring</dt>
            <dd>Anyone curious</dd>
          </div>
        </dl>
      </section>
      <section className="answer" aria-labelledby="reply-title">
        <div>
          <h2 id="reply-title">Your reply</h2>
          <p>{artifact.description}</p>
        </div>
        <fieldset className="field">
          <legend>Are you coming?</legend>
          <div className="choices">
            {ANSWERS.map((option) => (
              <label key={option.value} className="choice">
                <input
                  type="radio"
                  name="rsvp-coming"
                  className="sr-only"
                  value={option.value}
                  checked={coming === option.value}
                  onChange={() => setComing(option.value)}
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="field">
          Your name
          <input
            value={name}
            autoComplete="name"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="field">
          Anything about food we should know?
          <textarea rows={3} value={food} onChange={(event) => setFood(event.target.value)} />
        </label>
        <Coming />
      </section>
    </main>
  );
}
