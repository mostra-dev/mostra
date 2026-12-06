/**
 * The guardrail for one-answer pages (MT-09), through the built `mostra` and a real daemon: a page
 * whose submission is `once` for the whole artifact warns with `MOSTRA_SUBMIT_ONCE_SHARED` when a
 * second person can reach it (the roster's second person, a second personal link) or a public
 * link does, and on a publish when it already is; a per-viewer page, one named for one answer in
 * total (`scope: "per-artifact"`) and a page one person holds never do.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cli, envelope, type TestHome, testHome } from "../support.ts";

const TUNNELS = fileURLToPath(new URL("../../../conformance/tunnels/", import.meta.url));

let home: TestHome;

/** A page with this submission config, in a directory of its own. */
function page(name: string, submission: string): string {
  const dir = join(home.root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "index.tsx"),
    `import { defineArtifact, useField } from "@mostra/react";

export const artifact = defineArtifact({ title: "${name}", submission: ${submission} });

export default function Page() {
  const [day, setDay] = useField("day", "");
  return <input aria-label="Day" value={day} onChange={(event) => setDay(event.target.value)} />;
}
`,
  );
  return dir;
}

/** The codes of every warning a command gave, from its JSON envelope. */
async function warned(args: string[]): Promise<string[]> {
  const ran = await cli([...args, "--json"], { env: home.env });
  const value = envelope(ran);
  expect(value.ok, ran.stderr).toBe(true);
  return (value.warnings as { code: string }[]).map((warning) => warning.code);
}

const SHARED = "MOSTRA_SUBMIT_ONCE_SHARED";

beforeAll(() => {
  home = testHome({ MOSTRA_TEST_TUNNELS: TUNNELS });
});

afterAll(async () => {
  await home.cleanup();
});

describe("a one-answer page that more than one person can reach", () => {
  it("warns at the roster's second person, and at a publish once it is so", async () => {
    const dir = page("poll", '{ policy: "once" }');
    expect(await warned(["publish", dir])).not.toContain(SHARED);
    expect(await warned(["roster", "add", dir, "ada"])).not.toContain(SHARED);
    expect(await warned(["roster", "add", dir, "ben"])).toContain(SHARED);
    expect(await warned(["publish", dir])).toContain(SHARED);
  }, 240_000);

  it("warns at the second personal link", async () => {
    const dir = page("links", '{ policy: "once" }');
    await warned(["publish", dir]);
    expect(await warned(["open", dir, "--new", "--viewer", "ada"])).not.toContain(SHARED);
    expect(await warned(["open", dir, "--new", "--viewer", "ben"])).toContain(SHARED);
  }, 240_000);

  it("warns at a public share, which anyone with the link opens", async () => {
    const dir = page("public", '{ policy: "once" }');
    await warned(["publish", dir]);
    expect(await warned(["share", dir, "--public"])).toContain(SHARED);
    await cli(["share", "stop", dir], { env: home.env });
  }, 240_000);

  it("stays quiet for a page each person answers, one named for one answer, and one person", async () => {
    const each = page("each", '{ policy: "once", scope: "per-viewer" }');
    await warned(["publish", each]);
    await warned(["roster", "add", each, "ada"]);
    expect(await warned(["roster", "add", each, "ben"])).not.toContain(SHARED);

    const meant = page("meant", '{ policy: "once", scope: "per-artifact" }');
    await warned(["publish", meant]);
    await warned(["roster", "add", meant, "ada"]);
    expect(await warned(["roster", "add", meant, "ben"])).not.toContain(SHARED);

    const one = page("one", '{ policy: "once" }');
    await warned(["publish", one]);
    expect(await warned(["roster", "add", one, "ada"])).not.toContain(SHARED);
    expect(await warned(["open", one, "--new", "--viewer", "ada"])).not.toContain(SHARED);
  }, 240_000);
});
