#!/usr/bin/env node
/**
 * The official MCP Registry's entry for Mostra (WP-26): `server.json` at the repository's root,
 * under the name `com.mostradev/mostra`, which `@mostra/cli`'s `package.json` carries as its
 * `mcpName`, so the registry can confirm that whoever publishes the entry owns the npm package. The
 * entry describes both ways to run the server: the npm package over stdio (`npx -y @mostra/cli
 * mcp`) and the hosted remote MCP server, the plugin's own (`tools/plugins/definition.ts`), and
 * names the plugin's icon as its repository serves it (D193 item 2). Publishing it is a release
 * step done by hand (docs/agents/release.md); this check holds the file to the registry's schema,
 * to the release and to the plugin on every change.
 *
 *   node tools/registry/check.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Ajv } from "ajv";
import { ROOT } from "../lib/repo.ts";
import { ICON_PATHS } from "../plugins/build.ts";
import { pngSize } from "../plugins/check.ts";
import { PLUGIN } from "../plugins/definition.ts";

/** The name the registry lists Mostra under, proven by a DNS TXT record on mostradev.com. */
export const REGISTRY_NAME = "com.mostradev/mostra";

interface ServerJson {
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly packages?: readonly {
    readonly registryType: string;
    readonly identifier: string;
    readonly version?: string;
    readonly transport: { readonly type: string };
    readonly packageArguments?: readonly { readonly type: string; readonly value?: string }[];
  }[];
  readonly remotes?: readonly { readonly type: string; readonly url: string }[];
  readonly icons?: readonly unknown[];
}

/** Where the plugin's repository keeps its icon, which the registry's entry names. */
const PLUGIN_ICON_PATH = "assets/icon.png";

/** An icon as the registry's schema describes it. */
export interface RegistryIcon {
  readonly src: string;
  readonly mimeType: "image/png";
  readonly sizes: readonly string[];
}

/** The icon `server.json` must name, or why none can be named. */
export type ExpectedIcon =
  | { readonly icon: RegistryIcon | undefined }
  | { readonly problem: string };

/**
 * The icon `server.json` names (D193 item 2): the plugin's own (`PLUGIN.icon`), at the address its
 * repository serves it from `main`, which each release moves forward (D162), with its real size;
 * none when the plugin has no icon.
 */
export function registryIcon(root: string = ROOT): ExpectedIcon {
  if (PLUGIN.icon === undefined) return { icon: undefined };
  if (!(ICON_PATHS as readonly string[]).includes(PLUGIN_ICON_PATH))
    return {
      problem: `the plugin no longer places its icon at ${PLUGIN_ICON_PATH}, which server.json's icon names`,
    };
  let png: Buffer;
  try {
    png = readFileSync(join(root, PLUGIN.icon));
  } catch {
    return { problem: `${PLUGIN.icon}, the plugin's icon, can't be read` };
  }
  const size = pngSize(png);
  if (size === undefined) return { problem: `${PLUGIN.icon} isn't a PNG` };
  return {
    icon: {
      src: `https://raw.githubusercontent.com/${PLUGIN.repositorySlug}/main/${PLUGIN_ICON_PATH}`,
      mimeType: "image/png",
      sizes: [`${size.width}x${size.height}`],
    },
  };
}

/** What's wrong with the repository's `server.json`, or nothing. */
export function registryProblems(root: string = ROOT): string[] {
  const problems: string[] = [];
  const schema = JSON.parse(
    readFileSync(
      join(root, "tools", "registry", "schemas", "server-2025-12-11.schema.json"),
      "utf8",
    ),
  ) as object;
  const server = JSON.parse(readFileSync(join(root, "server.json"), "utf8")) as ServerJson;
  const cli = JSON.parse(readFileSync(join(root, "packages", "cli", "package.json"), "utf8")) as {
    version: string;
    mcpName?: string;
  };
  // Formats (the URLs) aren't checked by the schema here: the URLs are checked by name below.
  const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
  const validate = ajv.compile(schema);
  if (!validate(server))
    problems.push(`server.json breaks the registry's schema: ${ajv.errorsText(validate.errors)}`);
  if (server.name !== REGISTRY_NAME)
    problems.push(`server.json's name is ${server.name}, want ${REGISTRY_NAME}`);
  if (cli.mcpName !== server.name)
    problems.push(
      `@mostra/cli's mcpName is ${cli.mcpName ?? "missing"}, server.json's name ${server.name}: the registry needs them equal`,
    );
  if (server.version !== cli.version)
    problems.push(
      `server.json is at ${server.version}, the release group at ${cli.version}: run node tools/release/versions.ts sync`,
    );
  const npm = server.packages?.find((pkg) => pkg.registryType === "npm");
  if (npm?.identifier !== "@mostra/cli" || npm.version !== cli.version)
    problems.push(`server.json's npm package must be @mostra/cli at ${cli.version}`);
  if (npm && (npm.transport.type !== "stdio" || npm.packageArguments?.[0]?.value !== "mcp"))
    problems.push("server.json's npm package must start `mostra mcp` over stdio");
  const remote = PLUGIN.features.remoteMcp;
  const remotes = server.remotes ?? [];
  if (remote.enabled) {
    if (
      remotes.length !== 1 ||
      remotes[0]?.url !== remote.url ||
      remotes[0]?.type !== "streamable-http"
    )
      problems.push(
        `server.json's one remote must be the plugin's remote MCP server, ${remote.url}, over streamable-http`,
      );
  } else if (remotes.length > 0)
    problems.push("server.json lists a remote the plugin has turned off");
  // The registry shows the icon the entry names, so the entry names the plugin's (D193 item 2).
  const expected = registryIcon(root);
  if ("problem" in expected) problems.push(expected.problem);
  else if (expected.icon === undefined) {
    if (server.icons !== undefined)
      problems.push("server.json names an icon the plugin doesn't have");
  } else if (!isDeepStrictEqual(server.icons, [expected.icon]))
    problems.push(
      `server.json's icons must be exactly the plugin's icon, [${JSON.stringify(expected.icon)}], so the registry shows it`,
    );
  // The hosted service is labelled beta until its paid plans are generally available (WP-26):
  // the listing says so exactly while the plugin's definition does.
  const saysBeta = /\bbeta\b/i.test(server.description);
  if (remote.enabled && remote.beta && !saysBeta)
    problems.push(
      "server.json's description must say the hosted server is in beta (remoteMcp.beta)",
    );
  if (!(remote.enabled && remote.beta) && saysBeta)
    problems.push("server.json's description says beta, but remoteMcp.beta is off");
  return problems;
}

if (import.meta.main) {
  const problems = registryProblems();
  if (problems.length > 0) {
    console.error(`✗ server.json\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    process.exit(1);
  }
  console.log(
    `✓ server.json: ${REGISTRY_NAME} at the release's version, as @mostra/cli's mcpName names it`,
  );
}
