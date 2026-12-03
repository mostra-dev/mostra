/**
 * What commands share: naming artifacts and sources on the command line, and reading JSON values.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  type ArtifactRef,
  createDiagnostic,
  type Diagnostic,
  RpcError,
  type SourceRef,
} from "@mostra/protocol";
import type { CommandContext } from "../command.ts";
import { usage } from "../parse.ts";

const ARTIFACT_ID = /^art_[0-9A-HJKMNP-TV-Z]{26}$/;

/** An artifact named by its ID (`art_…`) or by a path, relative ones from `--cwd`. */
export function artifactRef(value: string, cwd: string): ArtifactRef {
  return ARTIFACT_ID.test(value) ? { artifactId: value } : { path: resolve(cwd, value) };
}

/** A source named the same way: a path, or the ID of an artifact (the path it was published from). */
export function sourceRef(value: string, cwd: string): SourceRef {
  return ARTIFACT_ID.test(value) ? { artifactId: value } : { path: resolve(cwd, value) };
}

/** A string argument the parser guaranteed. */
export function arg(context: CommandContext, name: string): string {
  const value = context.args[name];
  if (typeof value !== "string") throw usage(`<${name}> is missing.`);
  return value;
}

/** An optional string flag. */
export function flag(context: CommandContext, name: string): string | undefined {
  const value = context.flags[name];
  return typeof value === "string" ? value : undefined;
}

/** Parses a JSON value given on the command line, in a file or on stdin. */
export function parseJson(text: string, where: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw usage(`${where} isn't JSON: ${(error as Error).message}`);
  }
}

/** Reads a JSON value from `--value`, `--file` or `--stdin`, exactly one of them. */
export async function jsonInput(context: CommandContext, valueFlag = "value"): Promise<unknown> {
  const given = [valueFlag, "file", "stdin"].filter(
    (name) => context.flags[name] !== undefined && context.flags[name] !== false,
  );
  if (given.length !== 1) {
    throw usage(`Give the value with exactly one of --${valueFlag}, --file or --stdin.`);
  }
  if (context.flags["stdin"] === true) return parseJson(await context.readStdin(), "stdin");
  const file = flag(context, "file");
  if (file !== undefined) {
    let text: string;
    try {
      text = readFileSync(resolve(context.cwd, file), "utf8");
    } catch (error) {
      throw usage(
        `--file ${file} can't be read (${(error as NodeJS.ErrnoException).code ?? "error"}).`,
      );
    }
    return parseJson(text, file);
  }
  return parseJson(flag(context, valueFlag) ?? "", `--${valueFlag}`);
}

/** Indented JSON, for human output of structured results. */
export function pretty(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** The runtime's `service` command, as JSON. */
export async function service(
  context: CommandContext,
  action: "install" | "uninstall" | "status",
): Promise<{ manager: string; name: string; file: string; installed: boolean }> {
  const { stdout } = await context.runtime([
    "service",
    action,
    "--home",
    context.home,
    ...(context.flags["no-start"] === true ? ["--no-start"] : []),
  ]);
  const line = stdout.split("\n").find((text) => text.trim().startsWith("{"));
  let parsed: { status?: string; service?: unknown; diagnostic?: Diagnostic } = {};
  try {
    parsed = JSON.parse(line ?? "{}") as typeof parsed;
  } catch {
    // Reported below.
  }
  if (parsed.status === "ok" && parsed.service) {
    return parsed.service as { manager: string; name: string; file: string; installed: boolean };
  }
  throw new RpcError(
    parsed.diagnostic ??
      createDiagnostic("MOSTRA_ENV_SERVICE_FAILED", {
        message: `mostra-runtime service ${action} gave no answer.`,
      }),
  );
}

/** Whether a link's address is this computer's own (loopback), which nobody elsewhere can open. */
export function isLocalLink(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "[::1]" || host.startsWith("127.");
  } catch {
    return false;
  }
}

/**
 * The warning for links only this computer opens (#287, #297): links on its loopback address, and,
 * while no login service keeps Mostra running, links that stop answering when its background
 * process idles out. `undefined` when every link can be opened elsewhere.
 */
export async function localLinksWarning(
  context: CommandContext,
  urls: readonly string[],
): Promise<Diagnostic | undefined> {
  if (!urls.some(isLocalLink)) return undefined;
  const instance = await context.connection(false).catch(() => undefined);
  let idles = false;
  if (instance?.summary.mode === "daemon") {
    idles = !(await service(context, "status").then(
      (status) => status.installed,
      () => false,
    ));
  }
  return createDiagnostic("MOSTRA_SHARE_LINKS_LOCAL", {
    message: `${urls.length === 1 ? "This link opens" : "These links open"} only on this computer${
      idles
        ? ", and only while Mostra runs here: it stops after 30 idle minutes, and the links refuse connections until a mostra command starts it again"
        : ""
    }.`,
  });
}
