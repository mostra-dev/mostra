/**
 * MT-12 (#392, D194 item 1): a long report, about 300,000 characters in 1,800 paragraphs, for the
 * review layer's cost at rest. The end-to-end spec comments on words in 20 of them, then publishes
 * the page again with `EDITED` on: one word changes in 8 of the commented passages, so their words
 * are no longer anywhere on the page, the case that kept 1.0.0's renderer busy.
 */
import { defineArtifact } from "@mostra/react";

export const artifact = defineArtifact({ title: "A long report" });

/** Whether the commented words of `CHANGED`'s paragraphs have one word changed. */
const EDITED = false;

/** The paragraphs whose commented words change when the page is published again. */
const CHANGED: ReadonlySet<number> = new Set([45, 225, 405, 585, 765, 945, 1125, 1305]);

const WORDS =
  "the plan team week review draft city night trailer budget launch notes answer question page agent comment place words people round dates report season market weather river garden station window letter morning evening project design layout chart figure table section summary detail reason result change version order record number price margin cost value share growth risk choice option travel ticket museum harbour bridge tower forest valley coast island village street corner market square library school office studio kitchen engine signal channel stream source theme colour light shadow paper print voice music story chapter scene frame camera".split(
    " ",
  );

/** Paragraph `index`'s sentence: about 165 characters of words chosen by a seeded generator. */
function paragraph(index: number, edited: boolean): string {
  let state = (index + 1) * 2654435761;
  const next = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  const words: string[] = [];
  while (words.join(" ").length < 138) words.push(WORDS[next() % WORDS.length] as string);
  if (edited && CHANGED.has(index)) words[4] = "rewritten";
  const sentence = words.join(" ");
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}, as paragraph ${index + 1} says.`;
}

const PARAGRAPHS = Array.from({ length: 1800 }, (_, index) => paragraph(index, EDITED));

export default function Report() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "24px 20px", lineHeight: 1.5 }}>
      <h1>A long report</h1>
      {PARAGRAPHS.map((text, index) => (
        <p key={index} data-paragraph={index}>
          {text}
        </p>
      ))}
    </main>
  );
}
