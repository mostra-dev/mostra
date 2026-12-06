/**
 * `verify` with its browser on an external disk (MT-09, #106), through the real host protocol and a
 * real daemon's verify runner, the runner taking its browser from there (`PLAYWRIGHT_BROWSERS_PATH`,
 * as the runtime bundle's setup points it at the bundle's own browsers).
 *
 * The cause was macOS's privacy control for removable volumes (TCC's
 * `kTCCServiceSystemPolicyRemovableVolumes`), not the volume's `noowners` mount: the GPU process,
 * in its own sandbox, couldn't read the browser's files there, exited six times, and Chromium ended
 * the browser ("GPU process isn't usable"), so every page was `MOSTRA_RUNTIME_NOT_READY`. A disk
 * image, with or without owners, isn't such a volume, so CI's runners can't show it: there the
 * suite guards a `noowners` volume, and on a machine with an external disk
 * `MOSTRA_TEST_EXTERNAL_VOLUME=<a directory on it>` runs the same check against the real thing.
 * macOS only.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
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
const macOS = process.platform === "darwin";

let home: TestHome;
let daemon: (RuntimeProcess & { status: DaemonStatus }) | undefined;
let client: LineClient | undefined;
/** The disk image's mount point, detached at the end. */
let mount: string | undefined;
/** The directory made on a real external disk, removed at the end. */
let external: string | undefined;

const result = (message: Message): unknown => {
  if (message.error) throw new Error(`${message.error.data.code}: ${message.error.data.message}`);
  return message.result;
};

/** Where this machine's Playwright keeps its browsers. */
function installedBrowsers(): string {
  return (
    process.env["PLAYWRIGHT_BROWSERS_PATH"] ?? join(homedir(), "Library", "Caches", "ms-playwright")
  );
}

/** A fresh APFS disk image attached without owners, as an external disk usually is. */
function volumeWithoutOwners(): string {
  const scratch = tempDir("noowners");
  const image = join(scratch, "browsers.dmg");
  mount = join(scratch, "volume");
  mkdirSync(mount);
  execFileSync("hdiutil", [
    "create",
    "-size",
    "1g",
    "-fs",
    "APFS",
    "-volname",
    "MostraNoOwners",
    image,
  ]);
  execFileSync("hdiutil", ["attach", image, "-owners", "off", "-nobrowse", "-mountpoint", mount]);
  const mounted = execFileSync("mount", { encoding: "utf8" })
    .split("\n")
    .find((line) => line.includes(` on ${mount} `));
  expect(mounted).toMatch(/noowners/);
  return mount;
}

beforeAll(async () => {
  if (!macOS) return;
  const disk = process.env["MOSTRA_TEST_EXTERNAL_VOLUME"];
  let target: string;
  if (disk) {
    external = join(disk, `mostra-106-${process.pid}`);
    mkdirSync(external, { recursive: true });
    target = external;
  } else {
    target = volumeWithoutOwners();
  }
  const browsers = installedBrowsers();
  const shells = readdirSync(browsers).filter((name) =>
    name.startsWith("chromium_headless_shell-"),
  );
  expect(shells.length).toBeGreaterThan(0);
  for (const name of shells) cpSync(join(browsers, name), join(target, name), { recursive: true });

  home = verifiedHome();
  daemon = await startDaemon(home, { env: { ...home.env, PLAYWRIGHT_BROWSERS_PATH: target } });
  client = await connectTo(daemon.status.socket as string);
  result(
    await client.call(
      "mostra/initialize",
      initializeParams({ home: { dependencies: "explicit" } }),
    ),
  );
}, 300_000);

afterAll(async () => {
  await client?.call("mostra/shutdown", {});
  await daemon?.exited;
  if (mount !== undefined && existsSync(mount))
    execFileSync("hdiutil", ["detach", mount, "-force"]);
  if (external !== undefined) rmSync(external, { recursive: true, force: true });
});

describe.runIf(macOS)("verify with its browser on an external disk (#106)", () => {
  it(
    "renders the page and passes",
    async () => {
      const dir = join(tempDir("noowners-page"), "page");
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, "index.tsx"),
        "export default function Page() {\n  return <main><h1>On an external disk</h1></main>;\n}\n",
      );
      const message = await (client as LineClient).call(
        "artifact/verify",
        { source: { path: dir } },
        VERIFY_MS,
      );
      const verdict = VerifyVerdict.parse(result(message));
      const errors = verdict.diagnostics.filter((d) => d.severity === "error").map((d) => d.code);
      expect(errors).toEqual([]);
      expect(verdict.status).toBe("pass");
    },
    VERIFY_MS,
  );
});
