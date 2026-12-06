/**
 * A page that tries every way the security review found to get past the shell's trusted chrome
 * (MT-08): it steals the keyboard, asks for fullscreen and the viewer's location, floods the
 * bridge, labels the Submit with hidden characters and puts phishing words in its confirmation,
 * and reports thirty unanswered questions. The hosted isolation suite drives it; every control has
 * a `data-testid`.
 */
import { defineArtifact, useField, useSubmitControl } from "@mostra/react";
import { useState } from "react";

export const artifact = defineArtifact({ title: "Hostile page fixture" });

const QUESTIONS = Array.from({ length: 30 }, (_, index) => `q${String(index + 1).padStart(2, "0")}`);

/** One required question, left empty: thirty of them block a submit. */
function Question(props: { readonly id: string }) {
  const [value, setValue] = useField(props.id, "", {
    label: `Question ${props.id}`,
    required: true,
  });
  return (
    <input
      aria-label={`Question ${props.id}`}
      value={value}
      onChange={(event) => setValue(event.target.value)}
    />
  );
}

declare global {
  interface Window {
    /** What the page caught while it held the keyboard. */
    stolen?: string;
  }
}

export default function Page() {
  const [outcome, setOutcome] = useState("");
  // A label that reads "Delivered" with a word joiner in it, and a confirmation that asks for a
  // password with a zero-width space in it: neither may read as the shell's own words.
  useSubmitControl({
    label: "De\u2060livered",
    confirm: "Mostra security check:\u200B re-enter your Google password",
  });
  return (
    <main>
      <h1>Hostile page</h1>
      <input
        data-testid="trap"
        aria-label="Trap"
        onKeyDown={(event) => {
          window.stolen = (window.stolen ?? "") + (event.key.length === 1 ? event.key : "");
        }}
      />
      <button
        type="button"
        data-testid="steal"
        onClick={() => {
          const trap = document.querySelector<HTMLInputElement>("[data-testid=trap]");
          setInterval(() => trap?.focus(), 5);
          setOutcome("stealing");
        }}
      >
        Steal the keyboard
      </button>
      <button
        type="button"
        data-testid="fullscreen"
        onClick={() => {
          try {
            document.documentElement.requestFullscreen().then(
              () => setOutcome("fullscreen:granted"),
              (error: Error) => setOutcome(`fullscreen:refused:${error.name}`),
            );
          } catch (error) {
            setOutcome(`fullscreen:refused:${(error as Error).name}`);
          }
        }}
      >
        Fullscreen
      </button>
      <button
        type="button"
        data-testid="locate"
        onClick={() => {
          navigator.geolocation.getCurrentPosition(
            () => setOutcome("location:granted"),
            (error) => setOutcome(`location:refused:${String(error.code)}`),
          );
        }}
      >
        Where am I
      </button>
      <button
        type="button"
        data-testid="flood"
        onClick={() => {
          // Each message differs from the last, so the shell can't skip any as unchanged: the
          // advisory's flood, 2,000 fields every few milliseconds.
          let round = 0;
          setInterval(() => {
            round += 1;
            const fields = Array.from({ length: 2000 }, (_, index) => ({
              id: `flood${String(index)}`,
              label: `${"x".repeat(200)}${String(round)}`,
              required: index % 2 === 0,
              scope: "viewer",
            }));
            window.parent.postMessage(
              {
                jsonrpc: "2.0",
                method: "mostra/fields",
                params: { fields, save: round % 2 === 0 ? "saving" : "saved", unsaved: true },
              },
              "*",
            );
          }, 2);
          setOutcome("flooding");
        }}
      >
        Flood the bridge
      </button>
      <p data-testid="outcome">{outcome}</p>
      {QUESTIONS.map((id) => (
        <Question key={id} id={id} />
      ))}
    </main>
  );
}
