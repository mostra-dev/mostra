/**
 * A file pinned by its SHA-256, downloaded from a release (the review of MT-10): one way for every
 * pinned tool the repository fetches, so they retry, time out and check alike. The runtime
 * bundles' Node.js (`build.ts`), gitsign for the release's tag (`release-tag.ts`) and OSV-Scanner
 * for the advisories check (`tools/advisories/cli.ts`, through this file's command line) use it.
 *
 *   node packages/bundle/scripts/pinned-download.ts --url <url> --sha256 <hex> --out <file> [--executable]
 *
 * prints the file's path and exits 0, or names what went wrong and exits 1.
 *
 * Node.js built-ins only: `release-tag.ts` runs in the job that holds the release's OIDC token,
 * where nothing is installed (repository lint follows its imports).
 */
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";

/** Tries, the wait before each retry, and how long one try may take, body included. */
const ATTEMPTS = 3;
const BACKOFF_MS = [2000, 8000];
const TRY_TIMEOUT_MS = 5 * 60_000;

/** The SHA-256 of `bytes`, lowercase hex. */
export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Why a download failed: every try's reason, in order. */
export class DownloadFailed extends Error {
  readonly url: string;
  readonly problems: readonly string[];
  constructor(url: string, problems: readonly string[]) {
    super(`${url} couldn't be downloaded: ${problems.join("; ")}`);
    this.url = url;
    this.problems = problems;
  }
}

/** Whether an answer is worth another try: a server error, a timeout (408) or a rate limit (429). */
export function retryable(status: number): boolean {
  return status >= 500 || status === 408 || status === 429;
}

/**
 * The bytes at `url`, in at most three tries, as the SDK's installer fetches a bundle (D142 item
 * 4): a failed connection, a body cut off, a try past its time limit, a server error, 408 or 429 is
 * tried again after 2 s, then 8 s; any other answer (a 404 among them) fails at once.
 */
export async function downloadBytes(
  url: string,
  options: {
    readonly fetch?: typeof fetch;
    readonly sleep?: (ms: number) => Promise<void>;
    readonly timeoutMs?: number;
  } = {},
): Promise<Buffer> {
  const get = options.fetch ?? fetch;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const problems: string[] = [];
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await sleep(BACKOFF_MS[attempt - 2] ?? 8000);
    try {
      // One time limit and one catch for the answer and its whole body: a connection that drops
      // while the body streams is retried like one that never answered.
      const response = await get(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(options.timeoutMs ?? TRY_TIMEOUT_MS),
      });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      problems.push(`try ${attempt}: ${response.status}`);
      if (!retryable(response.status)) break;
    } catch (error) {
      const cause = (error as { cause?: { message?: string } }).cause?.message;
      problems.push(`try ${attempt}: ${(error as Error).message}${cause ? ` (${cause})` : ""}`);
    }
  }
  throw new DownloadFailed(url, problems);
}

/** The bytes at `url` were not the pinned ones: nothing was written. */
export class PinMismatch extends Error {
  readonly url: string;
  readonly actual: string;
  readonly expected: string;
  constructor(url: string, actual: string, expected: string) {
    super(`${url} is ${actual}, not the pinned ${expected}; nothing was written.`);
    this.url = url;
    this.actual = actual;
    this.expected = expected;
  }
}

/**
 * `file` holding exactly the pinned bytes: kept when it already does, else downloaded from `url`,
 * checked against `expected` before anything is written, and moved into place in one rename from a
 * partial file of this process's own, so a reader never meets a half-written or unchecked file.
 */
export async function installPinned(
  url: string,
  expected: string,
  file: string,
  options: { readonly executable?: boolean; readonly fetch?: typeof fetch } = {},
): Promise<{ readonly file: string; readonly sha256: string; readonly downloaded: boolean }> {
  if (existsSync(file) && sha256(readFileSync(file)) === expected)
    return { file, sha256: expected, downloaded: false };
  const bytes = await downloadBytes(url, options.fetch ? { fetch: options.fetch } : {});
  const actual = sha256(bytes);
  if (actual !== expected) throw new PinMismatch(url, actual, expected);
  mkdirSync(dirname(file), { recursive: true });
  const partial = `${file}.${process.pid}.partial`;
  writeFileSync(partial, bytes);
  if (options.executable) chmodSync(partial, 0o755);
  renameSync(partial, file);
  return { file, sha256: actual, downloaded: true };
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      url: { type: "string" },
      sha256: { type: "string" },
      out: { type: "string" },
      executable: { type: "boolean" },
    },
    strict: true,
  });
  if (!values.url || !values.sha256 || !values.out) {
    console.error(
      "usage: pinned-download.ts --url <url> --sha256 <hex> --out <file> [--executable]",
    );
    process.exit(2);
  }
  try {
    const installed = await installPinned(values.url, values.sha256, resolve(values.out), {
      executable: values.executable === true,
    });
    console.log(installed.file);
  } catch (error) {
    console.error(`✗ ${(error as Error).message}`);
    process.exit(1);
  }
}
