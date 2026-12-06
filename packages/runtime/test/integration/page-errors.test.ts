/**
 * What `verify` makes of the page's error events (MT-09, #288), through the real host protocol and
 * a real daemon's verify runner: one with no error object is named by its message, never "null",
 * and the browser's ResizeObserver loop notice is a hint; and a page that uses one field ID twice
 * (#233) renders, sharing one value, with verify's hint, or names the ID when the two disagree;
 * and the smoke test ends when the page is still (an operator's request 18): a control its interaction
 * removed never holds it, and a page that never settles is counted and named.
 * A suite of its own, in the `kit` group:
 * macOS `verify` reached its 10 minutes with it (CI run 47226995962).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { VerifyVerdict } from "@mostra/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  connectTo,
  type DaemonStatus,
  initializeParams,
  type LineClient,
  type Message,
  type RuntimeProcess,
  startDaemon,
  type TestHome,
  tempDir,
  verifiedHome,
} from "../support.ts";

const VERIFY_MS = 300_000;

let home: TestHome;
let daemon: RuntimeProcess & { status: DaemonStatus };
let client: LineClient;

const result = (message: Message): unknown => {
  if (message.error) throw new Error(`${message.error.data.code}: ${message.error.data.message}`);
  return message.result;
};

/** An artifact directory with these files. */
function artifact(name: string, files: Record<string, string>): string {
  const dir = join(tempDir(`page-errors-${name}`), name);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

async function verify(path: string): Promise<VerifyVerdict> {
  const message = await client.call("artifact/verify", { source: { path } }, VERIFY_MS);
  return VerifyVerdict.parse(result(message));
}

const codes = (verdict: VerifyVerdict, severity: "error" | "warning" | "hint"): string[] =>
  verdict.diagnostics.filter((d) => d.severity === severity).map((d) => d.code);

const find = (verdict: VerifyVerdict, code: string) =>
  verdict.diagnostics.filter((d) => d.code === code);

beforeAll(async () => {
  home = verifiedHome();
  daemon = await startDaemon(home);
  client = await connectTo(daemon.status.socket as string);
  result(
    await client.call(
      "mostra/initialize",
      initializeParams({ home: { dependencies: "explicit" } }),
    ),
  );
});

afterAll(async () => {
  await client?.call("mostra/shutdown", {});
  await daemon?.exited;
});

describe("error events with no error (#288)", () => {
  it(
    "names an error event by its message, never 'null', and takes a ResizeObserver loop as the browser's notice",
    async () => {
      const verdict = await verify(
        join(
          artifact("resize-loop", {
            "page.tsx": `import { useEffect, useRef } from "react";
export default function Page() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = box.current as HTMLDivElement;
    let rounds = 0;
    // Grows the box it observes, as a page scaling a frame to its container does.
    const observer = new ResizeObserver(() => {
      rounds += 1;
      if (rounds < 40) element.style.height = \`\${40 + rounds}px\`;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <main style={{ fontFamily: "system-ui", padding: 24 }}>
      <h1>A box that follows its size</h1>
      <div ref={box} style={{ height: 40, background: "#ddd" }}>Box</div>
    </main>
  );
}
`,
          }),
          "page.tsx",
        ),
      );
      expect(verdict.diagnostics.filter((d) => /: null$/.test(d.message))).toEqual([]);
      expect(codes(verdict, "error")).toEqual([]);
      expect(verdict.status).toBe("pass");
      expect(
        find(verdict, "MOSTRA_CONSOLE_WARNING").some((d) =>
          d.message.includes("ResizeObserver loop"),
        ),
      ).toBe(true);
      const named = await verify(
        join(
          artifact("error-event", {
            "page.tsx": `import { useEffect } from "react";
export default function Page() {
  useEffect(() => {
    window.dispatchEvent(new ErrorEvent("error", { message: "The chart's worker stopped", error: null }));
  }, []);
  return <main><h1>A page whose worker stops</h1></main>;
}
`,
          }),
          "page.tsx",
        ),
      );
      const reported = find(named, "MOSTRA_RUNTIME_PAGE_ERROR");
      expect(reported.some((d) => d.message.includes("The chart's worker stopped"))).toBe(true);
      expect(reported.filter((d) => /: null$/.test(d.message))).toEqual([]);
    },
    VERIFY_MS,
  );
});

describe("one field ID used twice (#233)", () => {
  /** A page whose two sections each ask a question on the same field. */
  const page = (second: string): string => `import { useField } from "@mostra/react";
function First() {
  const [embed, setEmbed] = useField("q.embed", "", { label: "Embed it in the summary?" });
  return (
    <label>
      Embed it in the summary?
      <input value={embed} onChange={(event) => setEmbed(event.target.value)} />
    </label>
  );
}
function Second() {
  ${second}
}
export default function Page() {
  return (
    <main style={{ fontFamily: "system-ui", padding: 24 }}>
      <h1>Two sections</h1>
      <section><h2>Summary</h2><First /></section>
      <section><h2>Details</h2><Second /></section>
    </main>
  );
}
`;

  it(
    "renders with one shared value and verify's hint, or names the ID when the two disagree",
    async () => {
      const shared = await verify(
        join(
          artifact("shared-field", {
            "page.tsx":
              page(`const [embed, setEmbed] = useField("q.embed", "", { label: "Embed it here too?" });
  return (
    <label>
      Embed it here too?
      <input value={embed} onChange={(event) => setEmbed(event.target.value)} />
    </label>
  );`),
          }),
          "page.tsx",
        ),
      );
      expect(codes(shared, "error")).toEqual([]);
      expect(shared.status).toBe("pass");
      expect(codes(shared, "hint")).toContain("MOSTRA_FIELD_SHARED");

      const clash = await verify(
        join(
          artifact("clashing-field", {
            "page.tsx":
              page(`const [count, setCount] = useField("q.embed", 0, { label: "How many?" });
  return (
    <button type="button" onClick={() => setCount(count + 1)}>
      How many? {count}
    </button>
  );`),
          }),
          "page.tsx",
        ),
      );
      // The first error names the field: no blank page and no render loop before it.
      expect(clash.status).toBe("fail");
      expect(clash.diagnostics[0]?.message).toContain("q.embed");
      expect(codes(clash, "error")).toContain("MOSTRA_FIELD_DUPLICATE_ID");
      expect(codes(clash, "error")).not.toContain("MOSTRA_RUNTIME_BLANK");
      expect(
        find(clash, "MOSTRA_RUNTIME_PAGE_ERROR").filter((d) => d.message.includes("#185")),
      ).toEqual([]);
      expect(
        find(clash, "MOSTRA_CONSOLE_ERROR").some((d) =>
          d.message.includes('the field "q.embed" is declared twice'),
        ),
      ).toBe(true);
    },
    VERIFY_MS,
  );
});

describe("a field used only inside a tab that isn't the default (#260)", () => {
  /** A page whose shared field mounts only in its second and third tabs. */
  const page = (
    heading: string,
  ): string => `import { defineArtifact, useField } from "@mostra/react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const artifact = defineArtifact({ title: "Lists in tabs" });

function List(props: { readonly name: string }) {
  const [done, setDone] = useField<Record<string, boolean>>("list.done", {}, { scope: "artifact" });
  return (
    <label>
      <input
        type="checkbox"
        checked={done[props.name] === true}
        onChange={(event) => setDone({ ...done, [props.name]: event.target.checked })}
      />
      {props.name} done
    </label>
  );
}

export default function Page() {
  return (
    <main style={{ padding: 24 }}>
      <h1>${heading}</h1>
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">Plan</TabsTrigger>
          <TabsTrigger value="b">Week one</TabsTrigger>
          <TabsTrigger value="c">Week two</TabsTrigger>
        </TabsList>
        <TabsContent value="a"><p>The plan, without a list.</p></TabsContent>
        <TabsContent value="b"><List name="one" /></TabsContent>
        <TabsContent value="c"><List name="two" /></TabsContent>
      </Tabs>
    </main>
  );
}
`;

  it(
    "raises no regression for it",
    async () => {
      const dir = artifact("tab-field", { "index.tsx": page("Lists") });
      const first = await client.call("artifact/publish", { source: { path: dir } }, VERIFY_MS);
      result(first);
      // Something unrelated changes; the field still mounts only in the other tabs.
      writeFileSync(join(dir, "index.tsx"), page("Lists, renamed"));
      const again = await verify(dir);
      expect(find(again, "MOSTRA_REGRESSION_FIELD_REMOVED")).toEqual([]);
      // A field really removed from the source still is reported: the unit suite's case.
    },
    VERIFY_MS,
  );
});

describe("a smoke test that ends when the page is still (an operator's request 18)", () => {
  it(
    "uses a questionnaire's controls in seconds, its comment box too, and counts no wait at its limit",
    async () => {
      const verdict = await verify(
        artifact("offsite", {
          "index.tsx": [
            'import { defineArtifact, useSubmitControl } from "@mostra/react";',
            'import { Choice, Question, Questionnaire } from "@mostra/kit/questionnaire";',
            "",
            "export const artifact = defineArtifact({",
            '  title: "Team offsite: which day works?",',
            '  submission: { policy: "once", scope: "per-viewer" },',
            '  kit: { theme: "studio" },',
            "});",
            "",
            "export default function Page() {",
            '  useSubmitControl({ label: "Send my answer" });',
            "  return (",
            '    <Questionnaire id="offsite" title="Team offsite" description="One question, under a minute.">',
            '      <Question id="day" title="Which day works for you?" required comments>',
            '        <Choice value="tue">Tuesday</Choice>',
            '        <Choice value="wed">Wednesday</Choice>',
            '        <Choice value="thu">Thursday</Choice>',
            "      </Question>",
            "    </Questionnaire>",
            "  );",
            "}",
            "",
          ].join("\n"),
        }),
      );
      expect(verdict.status).toBe("pass");
      // The "Add a comment" button becomes the box it opens: the smoke test reads the button it
      // used, never waits for it to come back, and uses the box it revealed.
      expect(verdict.timingsMs["smoke"]).toBeLessThan(20_000);
      expect(verdict.smoke.settleTimeouts).toBe(0);
      expect(verdict.smoke.interactions).toBeGreaterThanOrEqual(5);
      expect(find(verdict, "MOSTRA_SMOKE_SLOW_SETTLE")).toEqual([]);
    },
    VERIFY_MS,
  );

  it(
    "still waits its longest for a page whose server work never ends, counts each wait, and says what held it",
    async () => {
      const verdict = await verify(
        artifact("waiting", {
          "actions.ts": [
            '"use server";',
            'import { dryRun } from "@mostra/server";',
            "",
            "/** Work that never ends, in verify too: the page waits on it for good. */",
            "export async function wait(): Promise<string> {",
            "  if (dryRun()) await new Promise<never>(() => {});",
            '  return "done";',
            "}",
            "",
          ].join("\n"),
          "index.tsx": [
            'import { wait } from "./actions";',
            "",
            "export default function Page() {",
            "  return (",
            "    <main>",
            "      <h1>Work that never ends</h1>",
            '      <button type="button" onClick={() => void wait()}>Start</button>',
            "    </main>",
            "  );",
            "}",
            "",
          ].join("\n"),
        }),
      );
      expect(verdict.smoke.interactions).toBeGreaterThan(0);
      // The bound still holds: each wait ends at its limit, and each is counted.
      expect(verdict.smoke.settleTimeouts).toBe(verdict.smoke.interactions);
      const slow = find(verdict, "MOSTRA_SMOKE_SLOW_SETTLE");
      expect(slow).toHaveLength(1);
      expect(slow[0]?.severity).toBe("hint");
      expect(slow[0]?.message).toContain("server work stayed pending");
      // Mostra's own protocol is never named as the page's request (the review of #357, finding 2).
      expect(slow[0]?.message).not.toContain("/_mostra/");
    },
    VERIFY_MS,
  );
});
