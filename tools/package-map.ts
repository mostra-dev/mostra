/**
 * Package map P2 (REPO_STANDARDS §3, D65): every package Mostra will have, who it serves and what
 * it may depend on. This file is the single source for the dependency-cruiser boundary rules and
 * for `pnpm gen package`, so the rules for the whole map hold before most packages exist.
 */

/** Where a package's code runs, which decides whether Node built-ins are allowed. */
export type Environment = "neutral" | "browser" | "node";

/** One package of the map. */
export interface PackageRule {
  /** The npm name. */
  readonly name: string;
  /** The directory, relative to the repository root. */
  readonly dir: string;
  /** Who imports it (REPO_STANDARDS §3). */
  readonly audience: string;
  readonly environment: Environment;
  /** Workspace packages it may import. Imports of any other workspace package are violations. */
  readonly workspace: readonly string[];
  /**
   * Third-party packages it may import, or `"any"`. `"any"` still excludes what `environment`
   * rules out.
   */
  readonly external: readonly string[] | "any";
  /** Published to npm (then API reports, publint and attw apply). */
  readonly published: boolean;
}

// An extension contract imports nothing (D172): a plugin pins it alone, and its version moves only
// with the contract, never with the protocol's release.
const contract = (name: string): PackageRule => ({
  name: `@mostra/contract-${name}`,
  dir: `packages/contract-${name}`,
  audience: "plugin authors",
  environment: "neutral",
  workspace: [],
  external: [],
  published: true,
});

/** Every package in map P2. */
export const PACKAGE_MAP: readonly PackageRule[] = [
  {
    name: "@mostra/protocol",
    dir: "packages/protocol",
    audience: "everything",
    environment: "neutral",
    workspace: [],
    external: ["zod"],
    published: true,
  },
  {
    name: "@mostra/react",
    dir: "packages/react",
    audience: "artifact authors (browser)",
    environment: "browser",
    workspace: ["@mostra/protocol"],
    external: ["react", "react-dom", "react-router", "react-hook-form"],
    published: true,
  },
  {
    name: "@mostra/server",
    dir: "packages/server",
    audience: "artifact authors (worker)",
    environment: "node",
    workspace: ["@mostra/protocol"],
    external: "any",
    published: true,
  },
  {
    name: "@mostra/kit",
    dir: "packages/kit",
    audience: "artifact authors",
    environment: "browser",
    workspace: ["@mostra/protocol", "@mostra/react", "@mostra/themes"],
    external: "any",
    published: true,
  },
  {
    // Mostra's themes (UX-01): the tokens of every theme in light and dark as typed data, the
    // stylesheets and self-hosted faces made from them, and the templates for pages a server draws
    // and the mail an operator sends. One source for the shell, the server's pages, the kit and
    // whatever an operator builds; no code of its own reaches the network or the disk.
    name: "@mostra/themes",
    dir: "packages/themes",
    audience: "everything visual: the shell, the server's pages, the kit, operators",
    environment: "neutral",
    workspace: [],
    external: [],
    published: true,
  },
  {
    name: "@mostra/runtime",
    dir: "packages/runtime",
    audience: "runtime bundle",
    environment: "node",
    // `@mostra/plugin-mcp-app` is carried, never imported: its code runs only in plugin children
    // (RT-02, D175 item 3).
    workspace: ["@mostra/protocol", "@mostra/mcp", "@mostra/themes", "@mostra/plugin-mcp-app"],
    external: "any",
    published: true,
  },
  {
    name: "@mostra/worker",
    dir: "packages/worker",
    audience: "runtime bundle",
    environment: "node",
    workspace: ["@mostra/protocol", "@mostra/server"],
    external: "any",
    published: true,
  },
  {
    name: "@mostra/verify",
    dir: "packages/verify",
    audience: "runtime bundle",
    environment: "node",
    workspace: ["@mostra/protocol"],
    external: "any",
    published: true,
  },
  {
    name: "@mostra/shell",
    dir: "packages/shell",
    audience: "runtime bundle",
    environment: "browser",
    // The look comes from the themes (UX-01); the kit's components join with WP-20's pass.
    workspace: ["@mostra/protocol", "@mostra/kit", "@mostra/themes"],
    external: "any",
    published: true,
  },
  {
    // The warm set (D91): the packages every artifact resolves with no package.json. It has no
    // code; the builder links each build's node_modules to its dependencies. Unpublished: the
    // runtime bundle ships it (WP-11).
    name: "@mostra/warm",
    dir: "packages/warm",
    audience: "runtime bundle (the warm set artifacts resolve)",
    environment: "browser",
    workspace: ["@mostra/react", "@mostra/themes"],
    external: "any",
    published: false,
  },
  {
    // The runtime bundle (RT-01, D142): what it carries (its dependencies, deployed as the
    // bundle's lib/node_modules), its Node.js pins, the assembler and the smoke test. Unpublished.
    name: "@mostra/bundle",
    dir: "packages/bundle",
    audience: "the runtime bundle's assembler",
    environment: "node",
    workspace: [
      "@mostra/cli",
      "@mostra/protocol",
      "@mostra/runtime",
      "@mostra/sdk",
      "@mostra/shell",
      "@mostra/verify",
      "@mostra/worker",
    ],
    external: "any",
    published: false,
  },
  {
    name: "@mostra/pty-host",
    dir: "packages/pty-host",
    audience: "runtime bundle",
    environment: "node",
    workspace: ["@mostra/protocol"],
    external: "any",
    published: true,
  },
  {
    name: "@mostra/sdk",
    dir: "packages/sdk",
    audience: "JavaScript hosts",
    environment: "node",
    workspace: ["@mostra/protocol"],
    external: "any",
    published: true,
  },
  {
    // The MCP server's tools, resources and HTTP handler, independent of any transport (D164):
    // `mostra mcp` serves them locally, WP-30's remote server with its own ports.
    name: "@mostra/mcp",
    dir: "packages/mcp",
    audience: "MCP clients, through `mostra mcp` and the remote server",
    environment: "node",
    workspace: ["@mostra/protocol"],
    external: ["@modelcontextprotocol/server", "zod", "diff"],
    published: true,
  },
  {
    // The first first-party plugin (D175 items 2, 3): the MCP App exporter, on the exporter
    // contract, run only in a plugin child; the runtime bundle carries it for every home.
    name: "@mostra/plugin-mcp-app",
    dir: "plugins/mcp-app",
    audience: "every home (bundled), and anyone exporting an MCP App",
    environment: "node",
    workspace: ["@mostra/contract-exporter", "@mostra/protocol", "@mostra/themes"],
    external: ["rolldown"],
    published: true,
  },
  {
    name: "@mostra/cli",
    dir: "packages/cli",
    audience: "agents, people",
    environment: "node",
    workspace: ["@mostra/protocol", "@mostra/sdk", "@mostra/mcp"],
    external: "any",
    published: true,
  },
  {
    name: "create-mostra",
    dir: "packages/create-mostra",
    audience: "people",
    environment: "node",
    workspace: ["@mostra/cli"],
    external: "any",
    published: true,
  },
  {
    name: "@mostra/conformance",
    dir: "packages/conformance",
    audience: "host authors",
    environment: "node",
    workspace: ["@mostra/protocol", "@mostra/sdk"],
    external: "any",
    published: true,
  },
  contract("embed-engine"),
  contract("exporter"),
  contract("verify-check"),
  contract("anchor-provider"),
  contract("connector"),
  contract("cli-command"),
];

/**
 * The deep modules inside `@mostra/runtime` (REPO_STANDARDS §3). Each has one public `index.ts`,
 * and no module imports another's internals.
 */
export const RUNTIME_MODULES: readonly string[] = [
  "ledger",
  "interaction",
  "gateway",
  "addressing",
  "registry",
  "publish",
  "deps",
  "processes",
  "live",
  "actions",
  "workers",
  "secrets",
  "service",
  "verify",
  "gc",
  "dev",
  "plugins",
  "packs",
  "kit",
  "share",
  "review",
  "link",
  "server",
  "protocol-server",
  "builder",
  "home",
  "platform",
  "net",
  "instance",
];

/** Finds a package of the map by npm name. */
export function packageRule(name: string): PackageRule | undefined {
  return PACKAGE_MAP.find((rule) => rule.name === name);
}
