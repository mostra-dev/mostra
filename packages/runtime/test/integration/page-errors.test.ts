/**
 * What `verify` makes of the page's error events (MT-09, #288), through the real host protocol and
 * a real daemon's verify runner: one with no error object is named by its message, never "null",
 * and the browser's ResizeObserver loop notice is a hint. A suite of its own, in the `kit` group:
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
