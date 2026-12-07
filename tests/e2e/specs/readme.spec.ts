/// <reference lib="dom" />
/**
 * The README's "`await` a human", as people meeting Mostra read it (MT-10): every command it shows
 * runs as shown through the built `npm create mostra` and `mostra`, against a real daemon and a real
 * `mostra-runtime server`; its page sample is the page; three people answer on their own links in
 * a real browser, choosing what the README's results show them choosing; the README's `wait`
 * returns once the last one submits, and its `results` command prints what the README shows.
 *
 * Read from README.md itself, so the README can't drift from what the release does. The only
 * change made to a command is the server `mostra login` names, which here is the test's own. It
 * runs on the Chromium legs, where `verify`'s headless Chromium is installed.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { gotoShell, openInShell, saved } from "../support/client.ts";
import { BIN, CLI, CREATE, cliEnv, REPO, removeTree, startDaemon } from "../support/mostra.ts";
import { reserveShortLivedPort } from "../support/ports.ts";

/** What the README's "`await` a human" section shows. */
interface Shown {
  /** The agent's commands, in order, without their comments. */
  readonly commands: readonly string[];
  /** The command that prints the results, and what it prints. */
  readonly results: { readonly command: string; readonly output: readonly Answered[] };
  /** The page. */
  readonly page: string;
}

/** One result as the README shows it. */
interface Answered {
  readonly submission: { readonly viewer: { readonly ref: string } };
  readonly answers: Readonly<Record<string, unknown>>;
}

/** The fenced blocks of one README section, in order, with their language. */
function blocks(section: string): { lang: string; body: string }[] {
  return [...section.matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)].map((match) => ({
    lang: match[1] ?? "",
    body: match[2] ?? "",
  }));
}

function readme(): Shown {
  const text = readFileSync(join(REPO, "README.md"), "utf8");
  const start = text.indexOf("## `await` a human");
  expect(start, "the README's `await` a human section").toBeGreaterThan(0);
  const end = text.indexOf("\n## ", start + 1);
  const found = blocks(text.slice(start, end === -1 ? undefined : end));
  const [commands, results, page] = found;
  expect(found.map((block) => block.lang)).toEqual(["sh", "sh", "tsx"]);
  const lines = (results?.body ?? "").split("\n");
  const command = (lines[0] ?? "").replace(/^\$ /, "");
  return {
    commands: (commands?.body ?? "")
      .split("\n")
      .map((line) => line.replace(/\s+#.*$/, "").trim())
      .filter((line) => line !== ""),
    results: {
      command,
      output: JSON.parse(lines.slice(1).join("\n")) as Answered[],
    },
    page: page?.body ?? "",
  };
}

/** A shell's words: the README's commands quote nothing. */
const words = (command: string): string[] => command.split(/\s+/);

/** `value` holds everything `shown` does (objects by key, arrays by position). */
function holds(value: unknown, shown: unknown, at = "result"): void {
  if (shown === null || typeof shown !== "object") {
    expect(value, at).toEqual(shown);
    return;
  }
  expect(value, at).toBeInstanceOf(Object);
  for (const [key, inner] of Object.entries(shown))
    holds((value as Record<string, unknown>)[key], inner, `${at}.${key}`);
}

test.describe("the README's `await` a human (MT-10)", () => {
  test.describe.configure({ mode: "serial" });
  let port = 0;
  let server: ChildProcess | undefined;
  let daemon: Awaited<ReturnType<typeof startDaemon>> | undefined;
  let work = "";

  test.beforeAll(async ({ browserName }) => {
    if (browserName !== "chromium") return;
    const reserved = await reserveShortLivedPort();
    port = reserved.port;
    daemon = await startDaemon({ env: { MOSTRA_TEST_SERVER_ADDRESS: `127.0.0.1:${port}` } });
    const data = join(daemon.root, "server");
    mkdirSync(data, { recursive: true });
    const config = join(daemon.root, "server.json");
    writeFileSync(
      config,
      JSON.stringify({
        apiOrigin: `http://api.localhost:${port}`,
        domains: { active: `content.localhost:${port}` },
        scheme: "http",
        identityProviders: [{ id: "dev", kind: "development", label: "Development" }],
      }),
    );
    await reserved.release();
    server = spawn(
      process.execPath,
      [BIN, "server", "--data", data, "--config", config, "--listen", `127.0.0.1:${port}`],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    await new Promise<void>((resolve, reject) => {
      server?.stdout?.setEncoding("utf8");
      server?.stdout?.once("data", (line: string) =>
        line.includes('"started"') ? resolve() : reject(new Error(`server: ${line}`)),
      );
      server?.once("exit", (code) => reject(new Error(`the server exited (${code})`)));
    });
    // The agent's working directory: where `npm create` makes the page.
    work = mkdtempSync(join(daemon.root, "work-"));
  });

  test.afterAll(async () => {
    server?.kill("SIGTERM");
    daemon?.child.kill("SIGTERM");
    if (daemon) {
      await new Promise((resolve) => daemon?.child.once("exit", resolve));
      removeTree(daemon.root);
    }
  });

  /** Runs one program as the agent's shell would, in the working directory. */
  const run = (
    program: string,
    args: readonly string[],
  ): { child: ChildProcess; done: Promise<{ code: number; stdout: string; stderr: string }> } => {
    if (!daemon) throw new Error("not started");
    const scratch = join(daemon.root, "agent");
    mkdirSync(scratch, { recursive: true });
    const child = spawn(process.execPath, [program, ...args], {
      cwd: work,
      env: cliEnv(daemon.home, scratch),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });
    const done = new Promise<{ code: number; stdout: string; stderr: string }>((resolve) =>
      child.once("close", (code) => resolve({ code: code ?? -1, stdout, stderr })),
    );
    return { child, done };
  };

  /** One `mostra …` line of the README, run with the built CLI, and its `--json` envelope. */
  const mostra = async (
    command: string,
  ): Promise<{ code: number; result: Record<string, unknown> }> => {
    const [first, ...rest] = words(command);
    expect(first, command).toBe("mostra");
    const ran = await run(CLI, [...rest, "--json"]).done;
    const envelope = JSON.parse(ran.stdout.trim().split("\n").at(-1) ?? "{}") as {
      ok: boolean;
      result?: Record<string, unknown>;
      error?: unknown;
    };
    expect(envelope.ok, `${command}: ${ran.stdout}${ran.stderr}`).toBe(true);
    return { code: ran.code, result: envelope.result ?? {} };
  };

  /** `mostra login <server>`, the device approved on the server's page as a person does. */
  const login = async (command: string, page: Page): Promise<void> => {
    const [, verb, named] = words(command);
    expect(verb).toBe("login");
    // The README names Mostra Cloud's server; here it is the test's own.
    expect(named).toBe("https://api.mostradev.com");
    const origin = `http://api.localhost:${port}`;
    const signing = run(CLI, ["login", origin, "--json"]);
    let out = "";
    signing.child.stdout?.on("data", (chunk: string) => {
      out += chunk;
    });
    await expect.poll(() => out.includes("\n"), { timeout: 60_000 }).toBe(true);
    const first = JSON.parse(out.split("\n")[0] as string) as {
      event: { userCode: string; verificationUriComplete?: string; verificationUri: string };
    };
    await gotoShell(page, first.event.verificationUriComplete ?? first.event.verificationUri);
    await page.locator("input[name=user_code]").fill(first.event.userCode);
    await page.locator("input[name=name]").fill("Ada");
    // The second step names the machine before it is approved (MT-08).
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Link this machine?" })).toBeVisible();
    await page.getByRole("button", { name: "Approve this machine" }).click();
    await expect(page.getByText("The machine is linked to your account.")).toBeVisible();
    expect((await signing.done).code).toBe(0);
  };

  test("runs as shown, and three people's answers come back as the README shows them", async ({
    browser,
    browserName,
    page,
  }) => {
    test.skip(browserName !== "chromium", "verify's headless Chromium is on the Chromium legs");
    test.setTimeout(300_000);
    if (!daemon) throw new Error("not started");
    const shown = readme();
    // The README's steps, checked before anything runs: a missing or reordered step fails here,
    // and nothing ever reaches the server the README names.
    expect(
      shown.commands.map((command) => words(command).slice(0, 2).join(" ")),
      "the README's steps, in the order this suite runs them",
    ).toEqual([
      "npm create",
      "mostra verify",
      "mostra publish",
      "mostra login",
      "mostra share",
      "mostra wait",
    ]);
    const [create, verify, publish, signIn, share, wait] = shown.commands;

    // npm create mostra@latest <dir>: the published package's binary, built here.
    const createWords = words(create ?? "");
    expect(createWords.slice(0, 3)).toEqual(["npm", "create", "mostra@latest"]);
    const dir = createWords[3] as string;
    const made = await run(CREATE, [dir, "--json"]).done;
    expect(made.code, made.stdout + made.stderr).toBe(0);
    const artifactId = (JSON.parse(made.stdout) as { result: { artifactId: string } }).result
      .artifactId;
    // The page is the README's sample, keeping the ID `mostra new` gave it, as an agent's edit does.
    expect(shown.page).toContain("defineArtifact({\n");
    writeFileSync(
      join(work, dir, "index.tsx"),
      shown.page.replace("defineArtifact({\n", `defineArtifact({\n  id: "${artifactId}",\n`),
    );

    const verified = await mostra(verify ?? "");
    expect(verified.code).toBe(0);
    expect(verified.result["status"]).toBe("pass");
    expect((await mostra(publish ?? "")).code).toBe(0);
    await login(signIn ?? "", page);

    const shared = await mostra(share ?? "");
    const links = shared.result["respondents"] as { ref: string; link: { url: string } }[];
    const people = shown.results.output.map((one) => one.submission.viewer.ref);
    expect(links.map((one) => one.ref)).toEqual(people);

    // The agent waits for everyone, as the README's `wait` does.
    const waitWords = words(wait ?? "");
    expect(waitWords[0]).toBe("mostra");
    const waiting = run(CLI, [...waitWords.slice(1), "--timeout", "240s", "--json"]);
    let woke = false;
    void waiting.done.then(() => {
      woke = true;
    });

    // Each person opens their own link and answers what the README shows them answering.
    for (const [index, answered] of shown.results.output.entries()) {
      const link = links[index]?.link.url as string;
      const context = await browser.newContext();
      const person = await context.newPage();
      const frame = await openInShell(person, link);
      for (const [field, value] of Object.entries(answered.answers)) {
        expect(field).toBe("cover");
        await frame.getByRole("radio", { name: String(value) }).check();
      }
      await saved(person);
      await person.locator("#mostra-submit").click();
      await expect(person.locator("[data-mostra-submission]")).toHaveAttribute(
        "data-mostra-submission",
        "sent",
      );
      await context.close();
      if (index < shown.results.output.length - 1) expect(woke).toBe(false);
    }
    const waited = await waiting.done;
    expect(waited.code, waited.stdout + waited.stderr).toBe(0);
    expect(
      (
        JSON.parse(waited.stdout.trim().split("\n").at(-1) ?? "{}") as {
          result: { status: string };
        }
      ).result.status,
    ).toBe("satisfied");

    // The README's results command, as shown: what it prints holds what the README shows.
    const resultWords = words(shown.results.command);
    expect(resultWords[0]).toBe("mostra");
    const printed = await run(CLI, resultWords.slice(1)).done;
    expect(printed.code, printed.stderr).toBe(0);
    const results = JSON.parse(printed.stdout) as unknown[];
    expect(results).toHaveLength(shown.results.output.length);
    holds(results, shown.results.output);
  });
});
