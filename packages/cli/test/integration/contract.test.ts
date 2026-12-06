/**
 * A contract test per command (AX-01, AX-09), through the built `mostra` against a real daemon:
 * with `--json` and stdin a closed pipe, every command prints exactly one envelope on stdout (its
 * schema checked), ends with its documented exit code, never waits for an answer, and keeps logs
 * off stdout. J1 runs through it end to end: new, verify, publish, open, a viewer's submission,
 * wait and results (WP-10's handoff).
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  artifactCreateMethod,
  CapabilityLink,
  gcRunMethod,
  PublishReceipt,
  Results,
  VerifyVerdict,
} from "@mostra/protocol";
import { PLUGIN_CONTRACTS } from "@mostra/protocol/plugin";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commandName } from "../../src/command.ts";
import { COMMANDS } from "../../src/commands/index.ts";
import { exitCodes } from "../../src/help.ts";
import { parsesAsShown, shownCommands } from "../commands.ts";
import {
  asOtherUser,
  BIN,
  cli,
  envelope,
  eventually,
  probePath,
  type Ran,
  type TestHome,
  testHome,
  Viewer,
  WINDOWS,
  windowsHelper,
} from "../support.ts";

let home: TestHome;
const covered = new Set<string>();
let artifactDir = "";
let artifactId = "";
let link = "";

/** Runs a command with --json, checks the contract, and records that the command was covered. */
async function run(
  args: string[],
  expected: { code: number; ok: boolean; error?: string },
  input?: string,
  timeoutMs?: number,
): Promise<{ ran: Ran; result: unknown }> {
  const ran = await cli([...args, "--json"], {
    env: home.env,
    ...(input !== undefined ? { input } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
  });
  const value = envelope(ran);
  expect({ code: ran.code, ok: value.ok, error: value.error?.code }, ran.stderr).toEqual({
    code: expected.code,
    ok: expected.ok,
    error: expected.error,
  });
  const command = COMMANDS.find(
    (candidate) =>
      candidate.path.every((word, index) => args[index] === word) &&
      !COMMANDS.some(
        (longer) =>
          longer.path.length > candidate.path.length &&
          longer.path.every((word, index) => args[index] === word),
      ),
  );
  expect(command, args.join(" ")).toBeDefined();
  if (command) {
    covered.add(commandName(command));
    // Every exit code a command ends with is one its help documents.
    expect(exitCodes(command)).toContain(ran.code);
  }
  return { ran, result: value.result };
}

/** A real remote server for `login`, `share --cloud` and `logout` (WP-29, INTERFACES §18.7). */
let server: ChildProcess | undefined;
let serverPort = 0;
const SERVER_BIN = fileURLToPath(new URL("../../../runtime/dist/bin.js", import.meta.url));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

beforeAll(async () => {
  serverPort = await freePort();
  home = testHome({
    MOSTRA_OFFLINE: "1",
    // `share` runs the conformance kit's stand-ins for tailscale and cloudflared (D158).
    MOSTRA_TEST_TUNNELS: fileURLToPath(new URL("../../../conformance/tunnels/", import.meta.url)),
    // The test server's names (`*.localhost`) reach it on loopback, whatever they resolve to.
    MOSTRA_TEST_SERVER_ADDRESS: `127.0.0.1:${serverPort}`,
  });
  artifactDir = join(home.root, "review");
  const data = join(home.root, "server-data");
  const config = join(home.root, "server.json");
  writeFileSync(
    config,
    JSON.stringify({
      apiOrigin: `http://api.localhost:${serverPort}`,
      domains: { active: `content.localhost:${serverPort}` },
      scheme: "http",
      identityProviders: [{ id: "dev", kind: "development", label: "Development" }],
    }),
  );
  const started = spawn(
    process.execPath,
    [
      SERVER_BIN,
      "server",
      "--data",
      data,
      "--config",
      config,
      "--listen",
      `127.0.0.1:${serverPort}`,
    ],
    { stdio: ["ignore", "pipe", "inherit"], env: home.env },
  );
  server = started;
  await new Promise<void>((resolve, reject) => {
    started.stdout?.setEncoding("utf8");
    started.stdout?.once("data", (line: string) =>
      line.includes('"started"') ? resolve() : reject(new Error(`server: ${line}`)),
    );
    started.once("exit", (code) => reject(new Error(`the server exited (${code})`)));
  });
}, 60_000);

afterAll(async () => {
  server?.kill();
  await home.cleanup();
});

/** The release this CLI is: the version `mostra new`'s AGENTS.md pins. */
const CLI_VERSION = (
  JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
    version: string;
  }
).version;

describe("every command, with --json and no terminal", () => {
  it("new, verify, publish and open make an artifact a viewer can open (J1)", async () => {
    const created = await run(["new", artifactDir, "--title", "Sidebar review"], {
      code: 0,
      ok: true,
    });
    const parsed = artifactCreateMethod.result.parse(created.result);
    artifactId = parsed.artifactId;
    // The AGENTS.md it scaffolds (AX-06, WP-14) shows only commands that exist, as it shows them,
    // and pins the CLI of this release.
    expect(parsed.files).toEqual(["index.tsx", "AGENTS.md", "CLAUDE.md"]);
    const agents = readFileSync(join(artifactDir, "AGENTS.md"), "utf8");
    const shownByAgents = shownCommands(agents);
    expect(shownByAgents.length).toBeGreaterThan(4);
    expect(shownByAgents.filter((command) => !parsesAsShown(command))).toEqual([]);
    expect(agents).toContain(`@mostra/cli@${CLI_VERSION}`);
    // verify needs the Chromium headless shell `playwright-core` pins (runtime's AGENTS.md).
    const verified = await run(["verify", artifactDir], { code: 0, ok: true });
    expect(VerifyVerdict.parse(verified.result).status).toBe("pass");
    // verify's progress goes to stderr, never stdout.
    expect(verified.ran.stderr).toContain("verify:");
    const published = await run(["publish", artifactDir], { code: 0, ok: true });
    const receipt = PublishReceipt.parse(published.result);
    expect(receipt.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/a\/art_/);
    const opened = await run(["open", artifactDir, "--no-browser"], { code: 0, ok: true });
    const shown = CapabilityLink.parse(opened.result);
    expect(shown.url).toBe(receipt.url);
    expect(opened.ran.stderr).not.toContain("No browser opened");
    // An agent's shell isn't a terminal: no browser opens, and it says so (#114).
    const plain = await cli(["open", artifactDir], { env: home.env });
    expect(plain.code).toBe(0);
    expect(plain.stdout.trim()).toBe(receipt.url);
    expect(plain.stderr).toMatch(/No browser opened: .*[Gg]ive the person the link\./);
    link = shown.url;
  });

  it("export writes the page's front end as static, html or a snapshot; demo build builds its demos (VR-07, TM-08)", async () => {
    const folder = join(home.root, "front-end");
    const written = await run(["export", artifactId, "--as", "static", "--out", folder], {
      code: 0,
      ok: true,
    });
    expect(written.result).toMatchObject({ files: [folder], report: { as: "static" } });
    expect(readFileSync(join(folder, "index.html"), "utf8")).toMatch(
      /<meta name="mostra-target" content="static"\s*\/?>/,
    );
    const single = join(home.root, "front-end.html");
    await run(["export", artifactId, "--as", "html", "--out", single], { code: 0, ok: true });
    expect(statSync(single).isFile()).toBe(true);
    const frozen = join(home.root, "front-end-snapshot");
    const snapshot = await run(
      ["export", artifactId, "--as", "snapshot", "--no-shared-state", "--out", frozen],
      { code: 0, ok: true },
    );
    expect(snapshot.result).toMatchObject({
      report: { snapshot: { sharedState: { included: false } } },
    });
    expect(existsSync(join(frozen, "snapshot.json"))).toBe(true);
    // A flag that doesn't go with the class is a usage error, before anything is written.
    await run(
      ["export", artifactId, "--as", "html", "--base", "/sub/", "--out", join(home.root, "x.html")],
      {
        code: 2,
        ok: false,
        error: "MOSTRA_CLI_USAGE",
      },
    );
    expect(existsSync(join(home.root, "x.html"))).toBe(false);
    // Nor is a flag dropped for a plugin's exporter, or an exporter's option for a built-in class:
    // a CI step relying on --strict never passes because the class ignores it (WP-24 review,
    // finding 11).
    for (const [args, out] of [
      [["--as", "mcp-app", "--strict"], "app"],
      [["--as", "mcp-app", "--base", "/sub/"], "app-base"],
      [["--as", "mcp-app", "--no-shared-state"], "app-shared"],
      [["--as", "bundle", "--strict"], "bundle.tar.zst"],
      [["--as", "static", "--option", "prefersBorder=false"], "static-option"],
    ] as const) {
      await run(["export", artifactId, ...args, "--out", join(home.root, out)], {
        code: 2,
        ok: false,
        error: "MOSTRA_CLI_USAGE",
      });
      expect(existsSync(join(home.root, out)), args.join(" ")).toBe(false);
    }
    // A page without demos builds none.
    const built = await run(["demo", "build", artifactDir], { code: 0, ok: true });
    expect(built.result).toMatchObject({ demos: [] });
  });

  it("export writes a bundle and run makes it the same version in another home (RM-01)", async () => {
    const bundle = join(home.root, "review.tar.zst");
    const exported = await run(["export", artifactId, "--out", bundle], { code: 0, ok: true });
    expect(exported.result).toMatchObject({ files: [bundle] });
    const { versionId } = exported.result as { versionId: string };
    // Writing over it again is refused, and it keeps the first bundle.
    await run(["export", artifactId, "--out", bundle], {
      code: 1,
      ok: false,
      error: "MOSTRA_ARTIFACT_DIR_NOT_EMPTY",
    });
    const other = testHome({ MOSTRA_OFFLINE: "1" });
    try {
      const imported = await cli(["run", bundle, "--json"], { env: other.env });
      const value = envelope(imported);
      expect({ code: imported.code, ok: value.ok }, imported.stderr).toEqual({ code: 0, ok: true });
      const receipt = PublishReceipt.parse(value.result);
      expect(receipt).toMatchObject({ artifactId, versionId, version: 1, reused: false });
      covered.add("run");
      // `--into-existing` reaches the import (MT-08): the version is the home's now, found again.
      const again = await cli(["run", bundle, "--into-existing", "--json"], { env: other.env });
      expect(PublishReceipt.parse(envelope(again).result)).toMatchObject({
        versionId,
        reused: true,
      });
      // A file that isn't a bundle is refused with its own code, exit 1.
      const notBundle = join(other.root, "x.tar.zst");
      writeFileSync(notBundle, "not a bundle");
      const refused = await cli(["run", notBundle, "--json"], { env: other.env });
      expect(refused.code).toBe(1);
      expect(envelope(refused).error?.code).toBe("MOSTRA_ARTIFACT_BUNDLE_INVALID");
    } finally {
      await cli(["daemon", "stop", "--json"], { env: other.env });
      await other.cleanup();
    }
  }, 120_000);

  it("plugin validate, list, add and remove check plugins through the lockfile (EX-01, EX-02)", async () => {
    const version = (PLUGIN_CONTRACTS.exporter.implements.at(-1) as string) ?? "0.0.0";
    const plugin = join(home.root, "plugin");
    mkdirSync(plugin, { recursive: true });
    writeFileSync(
      join(plugin, "package.json"),
      `${JSON.stringify(
        {
          name: "mostra-contract-fixture",
          version: "1.0.0",
          type: "module",
          license: "MIT",
          mostra: {
            name: "dev.mostra.fixtures/contract",
            contracts: { exporter: `^${version}` },
            contributes: { exporters: [{ id: "contract", entry: "./exporter.js" }] },
            license: "MIT",
          },
        },
        null,
        2,
      )}\n`,
    );
    writeFileSync(
      join(plugin, "exporter.js"),
      `export default { contract: { name: "exporter", version: ${JSON.stringify(version)} }, id: "contract", output: { mediaType: "text/plain", layout: "file" }, async export() { return { files: [] }; } };\n`,
    );
    const valid = await run(["plugin", "validate", plugin], { code: 0, ok: true });
    expect(valid.result).toMatchObject({
      valid: true,
      plugin: { name: "dev.mostra.fixtures/contract" },
    });
    writeFileSync(join(plugin, "exporter.js"), "export default {};\n");
    const invalid = await run(["plugin", "validate", plugin], { code: 1, ok: true });
    expect(
      (invalid.result as { diagnostics: { code: string }[] }).diagnostics.map((d) => d.code),
    ).toContain("MOSTRA_PLUGIN_ENTRY_INVALID");
    const listed = await run(["plugin", "list", "--artifact", artifactDir], { code: 0, ok: true });
    expect(listed.result).toMatchObject({ plugins: [] });
    // This home is offline (MOSTRA_OFFLINE): a plugin its store lacks can't install.
    await run(["plugin", "add", "mostra-fixture-words", "--artifact", artifactDir], {
      code: 1,
      ok: false,
      error: "MOSTRA_DEP_OFFLINE",
    });
    await run(["plugin", "remove", "mostra-fixture-words", "--artifact", artifactDir], {
      code: 1,
      ok: false,
      error: "MOSTRA_PLUGIN_NOT_INSTALLED",
    });
    // Exactly one of --artifact and --global.
    await run(["plugin", "list", "--global", "--artifact", artifactDir], {
      code: 2,
      ok: false,
      error: "MOSTRA_CLI_USAGE",
    });
  }, 120_000);

  it("roster add, get and remove name expected respondents with personal links (CO-01, CO-03, D168)", async () => {
    const added = await run(
      ["roster", "add", artifactId, "ada@example.com", "--name", "Ada", "--request-id", "r1"],
      { code: 0, ok: true },
    );
    const first = added.result as {
      links: { ref: string; link: { url: string } }[];
      roster: { counts: { total: number } };
    };
    expect(first.links.map((entry) => entry.ref)).toEqual(["ada@example.com"]);
    expect(first.links[0]?.link.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/a\/art_.*#t=/);
    // Many at once, from stdin; the same person again keeps their link.
    const more = await run(
      ["roster", "add", artifactId, "--stdin"],
      { code: 0, ok: true },
      JSON.stringify([{ ref: "grace@example.com", name: "Grace" }, { ref: "ada@example.com" }]),
    );
    const second = more.result as { links: { ref: string; link: { url: string } }[] };
    expect(second.links.find((entry) => entry.ref === "ada@example.com")?.link.url).toBe(
      first.links[0]?.link.url,
    );
    // --name describes one respondent only: a usage error, exit 2.
    await run(["roster", "add", artifactId, "a", "b", "--name", "Two"], {
      code: 2,
      ok: false,
      error: "MOSTRA_CLI_USAGE",
    });
    const roster = await run(["roster", "get", artifactId], { code: 0, ok: true });
    expect(roster.result).toMatchObject({
      round: 1,
      complete: false,
      counts: { total: 2, notOpened: 2, drafting: 0, submitted: 0 },
    });
    const plain = await cli(["roster", "get", artifactId], { env: home.env });
    expect(plain.stdout).toContain("Round 1: 0 of 2 submitted");
    // This artifact takes one submission in all (once per artifact): no team wait can hold, exit 1.
    await run(["wait", artifactId, "--until", "submitted:all", "--timeout", "1s"], {
      code: 1,
      ok: false,
      error: "MOSTRA_TEAM_ROSTER_POLICY",
    });
    // --respondent names people on a hosted share only.
    await run(["share", artifactId, "--tailnet", "--respondent", "ada@example.com"], {
      code: 2,
      ok: false,
      error: "MOSTRA_CLI_USAGE",
    });
    const removed = await run(["roster", "remove", artifactId, "grace@example.com"], {
      code: 0,
      ok: true,
    });
    expect(removed.result).toMatchObject({
      removed: ["grace@example.com"],
      roster: { counts: { total: 1 } },
    });
  });

  it("wait ends still_waiting with exit 5, then returns the viewer's submission; results reads it", async () => {
    const waiting = await run(["wait", artifactId, "--until", "submitted", "--timeout", "1s"], {
      code: 5,
      ok: true,
    });
    expect(waiting.result).toMatchObject({ status: "still_waiting" });
    const viewer = await new Viewer().open(link);
    const submitted = await viewer.answerAndSubmit({ choice: "B" });
    expect(submitted.status, submitted.body).toBe(200);
    const satisfied = await run(["wait", artifactId, "--until", "submitted", "--timeout", "30s"], {
      code: 0,
      ok: true,
    });
    expect(satisfied.result).toMatchObject({ status: "satisfied" });
    const results = await run(["results", artifactId], { code: 0, ok: true });
    const parsed = Results.parse(results.result);
    expect(parsed.answers).toEqual({ choice: "B" });
    // Markdown without --json.
    const markdown = await cli(["results", artifactId], { env: home.env });
    expect(markdown.code).toBe(0);
    expect(markdown.stdout).toContain("## Answers");
    // Every submission, oldest first (D168); here the one there is.
    const all = await run(["results", artifactId, "--all"], { code: 0, ok: true });
    const listed = all.result as { results: unknown[]; cursor: string };
    expect(listed.results.map((one) => Results.parse(one).answers)).toEqual([{ choice: "B" }]);
    expect(Number(listed.cursor)).toBeGreaterThan(0);
    // The review (RV-05): choices and comment threads, as JSON, as Markdown, and into a directory.
    const review = await run(["review", "export", artifactId], { code: 0, ok: true });
    expect(review.result).toMatchObject({ format: "json", threads: 0, crops: 0 });
    const reviewText = await cli(["review", "export", artifactId], { env: home.env });
    expect(reviewText.code).toBe(0);
    expect(reviewText.stdout).toContain("# Review");
    const out = join(home.root, "review-out");
    const written = await run(["review", "export", artifactId, "--out", out], {
      code: 0,
      ok: true,
    });
    expect(written.result).toMatchObject({ format: "json", path: join(out, "review.json") });
    expect(existsSync(join(out, "review.json"))).toBe(true);
  });

  it("state get, set and patch write and read artifact state; a stale base is a conflict, exit 6", async () => {
    const set = await run(["state", "set", artifactId, "priorities", '["Ship"]'], {
      code: 0,
      ok: true,
    });
    const { revision } = set.result as { revision: string };
    const read = await run(["state", "get", artifactId], { code: 0, ok: true });
    expect(read.result).toMatchObject({ fields: { priorities: { value: ["Ship"] } } });
    await run(
      ["state", "patch", artifactId, "--ops", '[{"id":"priorities","value":["Ship","Test"]}]'],
      { code: 0, ok: true },
    );
    const stale = await run(
      ["state", "patch", artifactId, "--base", revision, "--stdin"],
      { code: 6, ok: true },
      '[{"id":"priorities","value":["Mine"]}]',
    );
    expect((stale.result as { conflicts: unknown[] }).conflicts).toHaveLength(1);
  });

  it("add: a bare name is the kit's item only where the kit has one, else an npm package (Opus review 9)", async () => {
    // Any other bare name is an npm package, through deps/add with its own result, as before the
    // kit (D181 item 7).
    const kitDir = join(home.root, "add-kit");
    mkdirSync(kitDir, { recursive: true });
    writeFileSync(
      join(kitDir, "index.tsx"),
      "export default function Page() {\n  return <main><h1>Add</h1></main>;\n}\n",
    );
    const npm = await run(["add", "zod", "--artifact", kitDir], { code: 0, ok: true });
    expect(npm.result).toMatchObject({ packages: [expect.objectContaining({ name: "zod" })] });
    expect(npm.result).not.toHaveProperty("items");
    const item = await run(["add", "button", "--artifact", kitDir], { code: 0, ok: true });
    expect(item.result).toMatchObject({ items: [expect.objectContaining({ name: "button" })] });
    expect(existsSync(join(kitDir, "components", "ui", "button.tsx"))).toBe(true);
  });

  it("push, add, secret set|list|rm, list and status", async () => {
    await run(["push", artifactId, "prices", "--value", '{"btc":64000}'], { code: 0, ok: true });
    // The suite's instance is offline (MOSTRA_OFFLINE), so a package the store lacks is refused at
    // once, never fetched (tests never reach the real registry).
    await run(["add", "@mostra-test/not-in-the-store", "--artifact", artifactDir], {
      code: 1,
      ok: false,
      error: "MOSTRA_DEP_OFFLINE",
    });
    const secret = "s3cret-value-never-printed";
    const stored = await run(
      ["secret", "set", "MAIL_TOKEN", "--artifact", artifactDir],
      { code: 0, ok: true },
      `${secret}\n`,
    );
    expect(stored.ran.stdout + stored.ran.stderr).not.toContain(secret);
    const listed = await run(["secret", "list", "--artifact", artifactDir], { code: 0, ok: true });
    expect(JSON.stringify(listed.result)).not.toContain(secret);
    expect(listed.result).toMatchObject({ secrets: [{ name: "MAIL_TOKEN", scope: "artifact" }] });
    await run(["secret", "rm", "MAIL_TOKEN", "--artifact", artifactDir], { code: 0, ok: true });
    await run(["secret", "set", "EMPTY"], { code: 2, ok: false, error: "MOSTRA_CLI_USAGE" }, "");
    const all = await run(["list"], { code: 0, ok: true });
    expect(
      (all.result as { artifacts: { id: string }[] }).artifacts.map((artifact) => artifact.id),
    ).toContain(artifactId);
    await run(["status"], { code: 0, ok: true });
    await run(["status", artifactId], { code: 0, ok: true });
  });

  it("open mints, rotates and revokes links", async () => {
    const fresh = await run(
      ["open", artifactId, "--new", "--scope", "view", "--ttl", "1h", "--no-browser"],
      { code: 0, ok: true },
    );
    const minted = CapabilityLink.parse(fresh.result);
    expect(minted.url).not.toBe(link);
    const rotated = await run(["open", artifactId, "--rotate", minted.tokenId, "--no-browser"], {
      code: 0,
      ok: true,
    });
    const replacement = CapabilityLink.parse(rotated.result);
    await run(["open", artifactId, "--revoke", replacement.tokenId], { code: 0, ok: true });
  });

  it("share opens a public and a tailnet share, lists them and stops them (D158)", async () => {
    const publicly = await run(["share", artifactId, "--public", "--ttl", "30m"], {
      code: 0,
      ok: true,
    });
    const shared = publicly.result as {
      shareId: string;
      url: string;
      via: string;
      mode: string;
      expiresAt: string;
    };
    expect(shared).toMatchObject({ via: "cloudflare", mode: "worker" });
    expect(Date.parse(shared.expiresAt) - Date.now()).toBeLessThanOrEqual(30 * 60_000);
    const tailnet = await run(["share", artifactId, "--tailnet"], { code: 0, ok: true });
    expect(tailnet.result).toMatchObject({ via: "tailnet", mode: "cookie" });
    // A person reads which of the device's ports the tailnet must let viewers reach.
    const ports = tailnet.result as { url: string; artifactOrigin: string; shareId: string };
    const told = await cli(["share", "stop", ports.shareId], { env: home.env });
    expect(told.code).toBe(0);
    const again = await cli(["share", artifactId, "--tailnet"], { env: home.env });
    expect(again.code).toBe(0);
    const [shellPort, framePort] = [ports.url, ports.artifactOrigin].map(
      (origin) => new URL(origin).port,
    );
    expect(again.stdout).toContain(`ports ${shellPort} and ${framePort} allowed`);
    // Exactly one of --tailnet and --public; --via only with --public; a public link lives 7 days at most.
    await run(["share", artifactId], { code: 2, ok: false, error: "MOSTRA_CLI_USAGE" });
    await run(["share", artifactId, "--tailnet", "--via", "funnel"], {
      code: 2,
      ok: false,
      error: "MOSTRA_CLI_USAGE",
    });
    await run(["share", artifactId, "--public", "--ttl", "8d"], {
      code: 3,
      ok: false,
      error: "MOSTRA_SHARE_TTL_INVALID",
    });
    const listed = await run(["share", "list", artifactId], { code: 0, ok: true });
    expect((listed.result as { shares: unknown[] }).shares).toHaveLength(2);
    const one = await run(["share", "stop", shared.shareId], { code: 0, ok: true });
    expect((one.result as { stopped: unknown[] }).stopped).toHaveLength(1);
    const rest = await run(["share", "stop", artifactId], { code: 0, ok: true });
    expect((rest.result as { stopped: unknown[] }).stopped).toHaveLength(1);
    const all = await run(["share", "list", "--all"], { code: 0, ok: true });
    expect(
      (all.result as { shares: { state: string }[] }).shares.every(
        (one) => one.state === "stopped",
      ),
    ).toBe(true);
  }, 120_000);

  it("login, share --cloud, status and logout through a real remote server (RM-02, §18.7)", async () => {
    const origin = `http://api.localhost:${serverPort}`;
    // An artifact of this test's own, so it runs on its own too.
    const cloudDir = join(home.root, "cloud");
    const made = await cli(["new", cloudDir, "--title", "Hosted review", "--json"], {
      env: home.env,
    });
    const cloudId = (envelope(made).result as { artifactId: string }).artifactId;
    const published = await cli(["publish", cloudDir, "--json"], { env: home.env });
    expect(published.code, published.stderr).toBe(0);
    // `login` streams the code to enter, then waits: the person approves on the server's page.
    const login = spawn(process.execPath, [BIN, "login", origin, "--json"], {
      env: home.env,
      cwd: home.root,
      stdio: ["pipe", "pipe", "pipe"],
    });
    login.stdin.end();
    let out = "";
    login.stdout.setEncoding("utf8");
    login.stdout.on("data", (chunk: string) => {
      out += chunk;
    });
    await eventually(() => out.includes("\n"), 60_000);
    const first = JSON.parse(out.split("\n")[0] as string) as {
      ok: boolean;
      event: { kind: string; userCode: string; verificationUri: string };
    };
    expect(first).toMatchObject({ ok: true, event: { kind: "code" } });
    expect(first.event.verificationUri).toBe(`${origin}/device`);
    const approved = await new Promise<number>((resolve, reject) => {
      const body = new URLSearchParams({
        user_code: first.event.userCode,
        name: "Ada",
        provider: "dev",
        decision: "approve",
      }).toString();
      const req = httpRequest(
        {
          host: "127.0.0.1",
          port: serverPort,
          path: "/device",
          method: "POST",
          setHost: false,
          headers: {
            host: `api.localhost:${serverPort}`,
            origin,
            "content-type": "application/x-www-form-urlencoded",
          },
        },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode ?? 0));
        },
      );
      req.on("error", reject);
      req.end(body);
    });
    expect(approved).toBe(200);
    const code = await new Promise<number>((resolve) =>
      login.once("close", (c) => resolve(c ?? -1)),
    );
    expect(code, out).toBe(0);
    const lines = out.trim().split("\n");
    const last = JSON.parse(lines[lines.length - 1] as string) as {
      ok: boolean;
      result: { status: string; instanceId: string };
    };
    expect(last).toMatchObject({ ok: true, result: { status: "signed-in" } });
    covered.add("login");

    // Linked: status names the server, connected and this home's default.
    let linked = false;
    for (let attempt = 0; attempt < 30 && !linked; attempt += 1) {
      const status = await run(["status"], { code: 0, ok: true });
      linked = ((status.result as { links?: { state: string }[] }).links ?? []).some(
        (one) => one.state === "connected",
      );
      if (!linked) await new Promise((resolve) => setTimeout(resolve, 500));
    }
    expect(linked).toBe(true);

    // share --cloud hosts the artifact and prints its hosted link; list and stop include it.
    const hosted = await run(["share", cloudId, "--cloud"], { code: 0, ok: true });
    const share = hosted.result as { shareId: string; url: string; via: string };
    expect(share.via).toBe("remote");
    expect(new URL(share.url).host).toBe(`content.localhost:${serverPort}`);
    await run(["share", cloudId, "--cloud", "--tailnet"], {
      code: 2,
      ok: false,
      error: "MOSTRA_CLI_USAGE",
    });
    await run(["share", cloudId, "https://elsewhere.example", "--tailnet"], {
      code: 2,
      ok: false,
      error: "MOSTRA_CLI_USAGE",
    });
    const listed = await run(["share", "list", cloudId], { code: 0, ok: true });
    expect((listed.result as { shares: { via: string }[] }).shares.map((one) => one.via)).toContain(
      "remote",
    );
    // pause and resume act here and on the server the artifact is hosted on (RM-09).
    const paused = await run(["pause", cloudId, "--reason", "Closed until Monday"], {
      code: 0,
      ok: true,
    });
    expect(paused.result).toEqual({ paused: true, by: "owner" });
    covered.add("pause");
    const resumed = await run(["resume", cloudId], { code: 0, ok: true });
    expect(resumed.result).toEqual({ paused: false });
    covered.add("resume");
    await run(["pause"], { code: 2, ok: false, error: "MOSTRA_CLI_USAGE" });
    const stopped = await run(["share", "stop", share.shareId], { code: 0, ok: true });
    expect((stopped.result as { stopped: unknown[] }).stopped).toHaveLength(1);

    // logout keeps the instance link unless --forget; signing in again needs a new approval.
    const out1 = await run(["logout"], { code: 0, ok: true });
    expect((out1.result as { servers: string[] }).servers).toEqual([origin]);
    const human = await cli(["logout"], { env: home.env });
    expect(human.code).toBe(0);
  }, 180_000);

  it("open --browser hands the browser a 0600 page holding a one-time launch URL, never a secret on its command line (Opus review findings 4, 7)", async () => {
    // A stand-in browser: Node.js running a script that records the arguments it was started with
    // (a program on every platform; Windows runs no shell script).
    const record = join(home.root, "browser-argv.txt");
    const opener = join(home.root, "fake-browser.mjs");
    writeFileSync(
      opener,
      `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(record)}, process.argv.slice(2).join("\\n") + "\\n");\n`,
    );
    // A `$BROWSER` list (`:` separated, `;` on Windows) whose first entry doesn't exist, and whose
    // second takes the page by %s.
    const separator = WINDOWS ? ";" : ":";
    const browser = `"${process.execPath}" "${opener}" --new %s`;
    // Windows: `%TEMP%` names a folder every local user may read, as an administrator's `C:\Temp`
    // does; the page must not go there (Opus review of WP-W2, finding 1). A file put straight in
    // it is the control: the other user reads that one.
    const shared = join(home.root, "shared-temp");
    const sharedEnv: Record<string, string> = {};
    if (WINDOWS) {
      mkdirSync(shared, { recursive: true });
      execFileSync("icacls", [shared, "/grant", "*S-1-5-32-545:(OI)(CI)RX"], { stdio: "ignore" });
      writeFileSync(join(shared, "control.txt"), "readable");
      sharedEnv["TEMP"] = shared;
      sharedEnv["TMP"] = shared;
    }
    const opened = await cli(["open", artifactId, "--browser", "--json"], {
      env: {
        ...home.env,
        ...sharedEnv,
        BROWSER: `${join(home.root, "missing-browser")}${separator}${browser}`,
      },
    });
    const value = envelope(opened);
    expect(value.result).toMatchObject({ opened: true });
    const linkSecret = new URL((value.result as { url: string }).url).hash.slice(1);
    // The whole record, not just the file: writeFileSync creates it before it writes it (#160).
    await eventually(() => existsSync(record) && readFileSync(record, "utf8").endsWith("\n"));
    const argv = readFileSync(record, "utf8").trim().split("\n");
    expect(argv[0]).toBe("--new");
    const page = argv[1] as string;
    // Nothing on the command line but a path: no ticket, no secret.
    expect(argv.join(" ")).not.toContain("#l=");
    expect(argv.join(" ")).not.toContain("#t=");
    expect(argv.join(" ")).not.toContain(linkSecret);
    // One descriptor for the mode and the text, so both describe the same file.
    const handle = openSync(page, "r");
    const mode = fstatSync(handle).mode & 0o777;
    const text = readFileSync(handle, "utf8");
    closeSync(handle);
    if (WINDOWS) {
      // Windows keeps no modes: the page is under the user's own profile, never `%TEMP%`, and
      // another local user can neither list nor read it (the profile's access list), though they
      // read what `%TEMP%` holds.
      expect(page.startsWith(shared)).toBe(false);
      expect(
        asOtherUser(`file:${page}`, `dir:${dirname(page)}`, `file:${join(shared, "control.txt")}`),
      ).toEqual([
        expect.objectContaining({ read: false, readWrite: false }),
        expect.objectContaining({ read: false, readWrite: false }),
        expect.objectContaining({ read: true }),
      ]);
      rmSync(dirname(page), { recursive: true, force: true });
    } else {
      expect(mode).toBe(0o600);
      expect(statSync(dirname(page)).mode & 0o777).toBe(0o700);
    }
    expect(text).not.toContain(linkSecret);
    const launch = /location\.replace\("([^"]+)"\)/.exec(text)?.[1] as string;
    expect(launch).toMatch(
      /^http:\/\/127\.0\.0\.1:\d+\/a\/art_[0-9A-Z]{26}#l=[0-9A-HJKMNP-TV-Z]{26}$/,
    );
    // The ticket opens the artifact once, as the link would; a second use is refused.
    const viewer = await new Viewer().open(launch);
    expect(viewer.viewId).toMatch(/^vw_/);
    await expect(new Viewer().open(launch)).rejects.toThrow(/exchange: 4\d\d/);
    // No browser could start: `opened` says so.
    const none = await cli(["open", artifactId, "--browser", "--json"], {
      env: { ...home.env, BROWSER: join(home.root, "missing-browser") },
    });
    expect(envelope(none).result).toMatchObject({ opened: false });
  });

  it("gc lists, then collects, exactly the same versions; doctor and docs", async () => {
    const dry = gcRunMethod.result.parse(
      (await run(["gc", "--dry-run"], { code: 0, ok: true })).result,
    );
    const real = gcRunMethod.result.parse((await run(["gc"], { code: 0, ok: true })).result);
    expect(real.versions).toEqual(dry.versions);
    const doctor = await run(["doctor"], { code: 0, ok: true });
    const names = (doctor.result as { checks: { name: string; status: string }[] }).checks.map(
      (check) => check.name,
    );
    for (const name of [
      "platform",
      "runtime",
      "home",
      "daemon",
      "ledger",
      "versions",
      "always-on",
      "telemetry",
    ])
      expect(names).toContain(name);
    const index = await run(["docs"], { code: 0, ok: true });
    expect((index.result as { markdown: string }).markdown).toContain("MOSTRA_DEP_MISSING");
    const page = await run(["docs", "MOSTRA_DEP_MISSING"], { code: 0, ok: true });
    expect((page.result as { url: string }).url).toMatch(/\/errors\/MOSTRA_DEP_MISSING$/);
    await run(["docs", "MOSTRA_NOPE_NOPE"], { code: 2, ok: false, error: "MOSTRA_CLI_USAGE" });
    // The Agent Skill ships in the build as the guide (WP-14): every reference, asset and example.
    const topics = (index.result as { topics: { topic: string }[] }).topics.map((t) => t.topic);
    const skill = fileURLToPath(new URL("../../../../skills/mostra/", import.meta.url));
    for (const name of readdirSync(join(skill, "references")))
      expect(topics).toContain(`guide/${name.replace(/\.md$/, "")}`);
    for (const name of readdirSync(join(skill, "assets", "examples")))
      expect(topics).toContain(`guide/examples/${name}`);
    const guide = await run(["docs", "guide"], { code: 0, ok: true });
    const guideText = (guide.result as { markdown: string }).markdown;
    expect(guideText).not.toMatch(/^---/m);
    expect(guideText).toContain("mostra docs guide/<name>");
    const example = await run(["docs", "guide/examples/inbox"], { code: 0, ok: true });
    expect((example.result as { markdown: string }).markdown).toContain(
      readFileSync(join(skill, "assets", "examples", "inbox", "actions.ts"), "utf8"),
    );
    // The showcase walkthrough is a reference like the others (D174 item 3), served from the
    // references folder with no entry of its own (MT-04 settled D174 item 7 so), with the note
    // on how its links read through the CLI.
    const walkthrough = await run(["docs", "guide/walkthrough"], { code: 0, ok: true });
    const shown = walkthrough.result as { topic: string; markdown: string; url: string };
    expect(shown.topic).toBe("guide/walkthrough");
    expect(shown.url).toMatch(/\/guide\/walkthrough$/);
    expect(shown.markdown).toContain("mostra docs guide/<name>");
    expect(shown.markdown).toContain(
      readFileSync(join(skill, "references", "walkthrough.md"), "utf8").split("\n")[0] as string,
    );
  });

  it("telemetry status, on and off answer without an instance", async () => {
    const status = await run(["telemetry", "status"], { code: 0, ok: true });
    expect(status.result).toMatchObject({ enabled: false, reason: "no-collector" });
    expect(envelope(status.ran).instance).toBeUndefined();
    await run(["telemetry", "on"], { code: 0, ok: true });
    await run(["telemetry", "off"], { code: 0, ok: true });
  });

  it("daemon status, stop, start, restart, install and uninstall (the service file only, --no-start)", async () => {
    const status = await run(["daemon", "status"], { code: 0, ok: true });
    expect(status.result).toMatchObject({ running: true });
    await run(["daemon", "stop"], { code: 0, ok: true });
    const stopped = await run(["daemon", "status"], { code: 0, ok: true });
    expect(stopped.result).toMatchObject({ running: false });
    const started = await run(["daemon", "start"], { code: 0, ok: true });
    expect(started.result).toMatchObject({ running: true, started: true });
    const before = (started.result as { pid: number }).pid;
    const restarted = await run(["daemon", "restart"], { code: 0, ok: true });
    expect((restarted.result as { pid: number }).pid).not.toBe(before);
    const installed = await run(["daemon", "install", "--no-start"], { code: 0, ok: true });
    expect(installed.result).toMatchObject({ installed: true });
    const removed = await run(["daemon", "uninstall", "--no-start"], { code: 0, ok: true });
    expect(removed.result).toMatchObject({ installed: false });
  });

  it("starts the daemon with relative path variables, as the command's directory names them (GPT and Opus reviews of WP-W2)", async () => {
    // The daemon runs in the file system's root, not the command's directory: every relative
    // path variable must reach it resolved where the command ran.
    const own = testHome();
    try {
      const project = join(own.root, "project");
      mkdirSync(project, { recursive: true });
      // The runtime's built directory, reached through a link inside the project, so the relative
      // entry names nothing from any other directory (a `../..` path would still reach it from
      // the file system's root, where `..` stays at the root).
      const dist = fileURLToPath(new URL("../../../runtime/dist", import.meta.url));
      symlinkSync(dist, join(project, "runtime"), "junction");
      const env: Record<string, string> = {
        ...own.env,
        MOSTRA_RUNTIME_BIN: join("runtime", "bin.js"),
      };
      // Windows has no runtime directory (its control endpoint is a named pipe, D150); its
      // helper, which the daemon starts its pipe with, is named relative instead, through a
      // link, as the runtime is.
      if (WINDOWS) {
        symlinkSync(dirname(windowsHelper()), join(project, "helper"), "junction");
        env["MOSTRA_WIN_HELPER"] = join("helper", "mostra-win.exe");
      } else env["MOSTRA_RUNTIME_DIR"] = "run";
      const ran = await cli(["daemon", "start", "--json"], { env, cwd: project });
      const value = envelope(ran);
      expect(value.ok, `${ran.stdout}\n${ran.stderr}`).toBe(true);
      expect(value.result).toMatchObject({ running: true, started: true });
      if (!WINDOWS) {
        expect(
          value.instance?.socket.startsWith(join(realpathSync(project), "run")),
          value.instance?.socket,
        ).toBe(true);
      }
      await cli(["daemon", "stop", "--json"], { env, cwd: project });
    } finally {
      // The link goes first, so nothing that cleans up walks into the runtime's directory.
      for (const link of ["runtime", "helper"]) {
        try {
          unlinkSync(join(own.root, "project", link));
        } catch {
          // Never made.
        }
      }
      await own.cleanup();
    }
  });

  it("host speaks the protocol on stdout and nothing else", async () => {
    const other = testHome();
    try {
      const request = `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "mostra/initialize",
        params: {
          client: { name: "test-host", version: "1.0.0" },
          revisions: ["2026-10-10"],
          capabilities: {},
          ports: [],
        },
      })}\n`;
      const ran = await cli(["host"], { env: other.env, input: request });
      const lines = ran.stdout.split("\n").filter((line) => line.length > 0);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(JSON.parse(line)).toMatchObject({ jsonrpc: "2.0" });
      expect(JSON.parse(lines[0] as string)).toMatchObject({
        id: 1,
        result: { instance: { mode: "host" } },
      });
      covered.add("host");
    } finally {
      await other.cleanup();
    }
  });

  it("mcp speaks MCP on stdout and nothing else, even with --json, and ends with its stdin (D164)", async () => {
    const other = testHome();
    try {
      const messages = [
        {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "contract", version: "1.0.0" },
          },
        },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      ];
      // Stdin stays open until the answers came: closing it is the client's shutdown (MCP's stdio
      // lifecycle), so a request still running then has nobody to answer.
      const child = spawn(process.execPath, [BIN, "mcp", "--json", "--embedded"], {
        env: other.env,
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      const answered = new Promise<void>((resolve) => {
        child.stdout.on("data", (chunk) => {
          stdout += chunk;
          if (stdout.split("\n").some((line) => line.includes('"id":2'))) resolve();
        });
      });
      for (const message of messages) child.stdin.write(`${JSON.stringify(message)}\n`);
      await answered;
      child.stdin.end();
      const code = await new Promise<number | null>((resolve) => child.on("exit", resolve));
      expect(code, stderr).toBe(0);
      const lines = stdout.split("\n").filter((line) => line.length > 0);
      for (const line of lines) expect(JSON.parse(line)).toMatchObject({ jsonrpc: "2.0" });
      expect(JSON.parse(lines[0] as string)).toMatchObject({
        id: 1,
        result: { serverInfo: { name: "mostra" } },
      });
      const tools = lines
        .map((line) => JSON.parse(line) as { id?: number; result?: { tools?: unknown[] } })
        .find((message) => message.id === 2);
      expect(tools?.result?.tools).toHaveLength(13);
      covered.add("mcp");
    } finally {
      await other.cleanup();
    }
  });

  it("dev streams NDJSON envelopes until Ctrl-C, then its result (VR-08, D140 items 12 and 15)", async () => {
    // Ctrl-C at a terminal; on Windows Ctrl+Break, which the probe sends to a group of its own
    // (Ctrl-C can't reach a process that leads its own console group).
    const pidFile = join(home.root, "dev.pid");
    const child = WINDOWS
      ? spawn(
          probePath(),
          ["group", pidFile, "--", process.execPath, BIN, "dev", artifactDir, "--json"],
          {
            env: home.env,
            stdio: ["pipe", "pipe", "pipe"],
          },
        )
      : spawn(process.execPath, [BIN, "dev", artifactDir, "--json"], {
          env: home.env,
          stdio: ["pipe", "pipe", "pipe"],
        });
    child.stdin.end();
    let stdout = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    const closed = new Promise<number>((done) => child.on("close", (code) => done(code ?? -1)));
    await eventually(() => stdout.includes('"kind":"started"'), 90_000);
    const first = JSON.parse(stdout.split("\n")[0] as string) as {
      ok: boolean;
      event: { kind: string; url: string };
      instance?: { home: string };
    };
    expect(first.ok).toBe(true);
    expect(first.event.kind).toBe("started");
    expect(first.event.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/a\/art_/);
    expect(first.instance?.home).toBeDefined();
    if (WINDOWS) {
      execFileSync(probePath(), ["ctrl-break", readFileSync(pidFile, "utf8").trim()], {
        windowsHide: true,
      });
    } else child.kill("SIGINT");
    const code = await closed;
    expect(code).toBe(0);
    const lines = stdout
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line));
    for (const line of lines) expect(line.ok).toBe(true);
    // `instance` on the first line only; the stream ends at the line with `result`.
    expect(lines.slice(1).some((line) => "instance" in line)).toBe(false);
    const last = lines.at(-1) as { result?: { stopped: string } };
    expect(last.result?.stopped).toBe("signal");
    expect(lines.slice(0, -1).every((line) => "event" in line)).toBe(true);
    covered.add("dev");
  }, 120_000);

  it("theme list and theme show name the themes on offer and what a page's stack sets (D181 item 6)", async () => {
    const listed = await run(["theme", "list"], { code: 0, ok: true });
    const themes = (listed.result as { themes: { id: string; builtIn?: boolean }[] }).themes;
    expect(themes.map((theme) => theme.id)).toEqual(expect.arrayContaining(["studio", "arcata"]));
    const shown = await run(["theme", "show", "arcata"], { code: 0, ok: true });
    expect(shown.result).toMatchObject({ stack: ["arcata"], id: "arcata" });
    // A page's own stack, with its CSS; an unknown theme is refused with its code.
    const page = join(home.root, "themed");
    mkdirSync(page, { recursive: true });
    writeFileSync(
      join(page, "index.tsx"),
      `import { defineArtifact } from "@mostra/react";\n\nexport const artifact = defineArtifact({ title: "Themed", kit: { theme: ["studio", "host"] } });\n\nexport default function Page() {\n  return <h1>Themed</h1>;\n}\n`,
    );
    const ofPage = await run(["theme", "show", "--artifact", page, "--css"], {
      code: 0,
      ok: true,
    });
    expect(ofPage.result).toMatchObject({ stack: ["studio", "host"], default: false });
    expect((ofPage.result as { css?: string }).css).toContain("--background");
    await run(["theme", "show", "nope"], { code: 1, ok: false, error: "MOSTRA_KIT_THEME_UNKNOWN" });
  });

  it("verify --fix writes the new form of every changed API and the base's own idiom, then passes (KT-08)", async () => {
    const dir = join(home.root, "churned");
    mkdirSync(dir, { recursive: true });
    // The smoke test is off: this checks the lint, the type check and the fixes, and each of the
    // four verifies would otherwise spend its smoke budget clicking the dialog (clients ran past
    // its deadline on macOS with it, WP-18's ci:full run 44914565149).
    const page = `import * as z from "zod";
import { defineArtifact, useField } from "@mostra/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const artifact = defineArtifact({ title: "Churned", verify: { smoke: false } });

const Email = z.string().email();

export default function Page() {
  const [email, setEmail] = useField("email", "", { label: "Email" });
  return (
    <main className="flex-shrink-0 p-6">
      <h1 className="bg-gradient-to-r from-primary to-accent">Churned</h1>
      <label>
        Email <input value={email} onChange={(event) => setEmail(event.currentTarget.value)} />
      </label>
      <p>{Email.safeParse(email).success ? "Valid" : "Not yet"}</p>
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="outline">Open the plan</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>The plan</DialogTitle>
        </DialogContent>
      </Dialog>
    </main>
  );
}
`;
    writeFileSync(join(dir, "index.tsx"), page);
    // Without --fix: the other base's idiom fails the type check, as itself, with its fix.
    const plain = await run(["verify", dir], { code: 1, ok: true }, undefined, 220_000);
    const before = VerifyVerdict.parse(plain.result);
    const codes = before.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).toContain("MOSTRA_KIT_WRONG_BASE");
    expect(codes.filter((code) => code === "MOSTRA_LINT_API_CHANGED")).toHaveLength(3);
    expect(codes).not.toContain("MOSTRA_TYPE_ERROR");
    expect(readFileSync(join(dir, "index.tsx"), "utf8")).toBe(page);

    // Two verifies, one after the fix: each as long as verify takes on a loaded runner.
    const fixed = await run(["verify", dir, "--fix"], { code: 0, ok: true }, undefined, 220_000);
    const after = fixed.result as VerifyVerdict & { fixed: { file: string; fixes: number }[] };
    expect(VerifyVerdict.parse(after).status).toBe("pass");
    expect(after.fixed).toEqual([{ file: "index.tsx", fixes: 4 }]);
    expect(
      after.diagnostics.filter(
        (d) => d.code.startsWith("MOSTRA_LINT") || d.code.startsWith("MOSTRA_KIT"),
      ),
    ).toEqual([]);
    const text = readFileSync(join(dir, "index.tsx"), "utf8");
    expect(text).toContain("const Email = z.email();");
    expect(text).toContain('className="shrink-0 p-6"');
    expect(text).toContain("bg-linear-to-r from-primary");
    expect(text).toContain(
      '<DialogTrigger render={<Button variant="outline" />}>Open the plan</DialogTrigger>',
    );
    expect(fixed.ran.stderr).toContain("fixed index.tsx");
    // Nothing left to fix: --fix says so and changes nothing.
    const again = await run(["verify", dir, "--fix"], { code: 0, ok: true }, undefined, 220_000);
    expect((again.result as { fixed: unknown[] }).fixed).toEqual([]);
    expect(readFileSync(join(dir, "index.tsx"), "utf8")).toBe(text);
  }, 720_000);

  it("a usage error, an unknown command and a timeout end with their codes", async () => {
    await run(["verify"], { code: 2, ok: false, error: "MOSTRA_CLI_USAGE" });
    const unknown = await cli(["frobnicate", "--json"], { env: home.env });
    expect(unknown.code).toBe(2);
    expect(envelope(unknown).error?.code).toBe("MOSTRA_CLI_UNKNOWN_COMMAND");
    // A request the instance can't finish in 1 ms: exit 4, MOSTRA_HOST_TIMEOUT.
    const slow = await cli(["verify", artifactDir, "--timeout", "1ms", "--json"], {
      env: home.env,
    });
    expect(slow.code).toBe(4);
    expect(envelope(slow).error?.code).toBe("MOSTRA_HOST_TIMEOUT");
    // With no daemon, the start is bounded by --timeout too, and says so (Opus review finding 7).
    const down = testHome();
    try {
      const starting = await cli(["list", "--timeout", "1ms", "--json"], { env: down.env });
      expect(starting.code).toBe(4);
      const error = envelope(starting).error as { code: string; message: string };
      expect(error.code).toBe("MOSTRA_HOST_TIMEOUT");
      expect(error.message).toContain("1 ms (--timeout)");
    } finally {
      await cli(["daemon", "stop", "--json"], { env: down.env });
      await down.cleanup();
    }
  });

  it("covers every command", () => {
    expect([...covered].sort()).toEqual(COMMANDS.map(commandName).sort());
  });
});
