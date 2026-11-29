/**
 * The one definition of Mostra's harness plugin (AX-10, D147, WP-14): who it is, what it carries
 * and which features are on. `build.ts` turns it into the plugin's repository, with each harness's
 * manifest as a real copy beside the one `skills/mostra/`; `check.ts` holds the result to every
 * harness's rules and to the directories' review rules.
 *
 * A feature a later package delivers is off here until that package turns it on, and the
 * package's specification says so (`tools/design/wp_specs.py`). Turning one on is the flag and its
 * few values below; the generator, the checks and the README's disclosures follow from them.
 */

/** A local MCP server the plugin starts, pinned to the release (D147, D148). */
export interface LocalMcpFeature {
  /** On once `mostra mcp` exists and its D148 marker is settled (WP-15). */
  readonly enabled: boolean;
  /** The package that turns it on. */
  readonly owner: "WP-15";
  /**
   * The CLI's arguments after `npx -y @mostra/cli@<version>`. WP-15 adds the marker that makes a
   * plugin-started server embedded use (D148) as an argument: Muse Code refuses an `env` in a
   * plugin's MCP entry, and an argument reaches every harness the same way.
   */
  readonly args: readonly string[];
  /**
   * The systems on which the server was started from every harness the plugin serves, with this
   * launch (`npx -y @mostra/cli@<version> mcp …`): the check refuses `enabled` until all three are
   * here (WP-14's Opus review, finding 9). On native Windows `npx` is `npx.cmd`, which a harness
   * that starts its servers without a shell can't run; WP-15 starts the server from each harness
   * on Windows (docs/agents/check-harness-plugins.md, step 3) and, where one can't, changes that
   * harness's launch in `build.ts` (`cmd /c`, as some harnesses document) before listing `win32`.
   */
  readonly verifiedOn: readonly ("darwin" | "linux" | "win32")[];
}

/** The remote MCP server with OAuth (D116, WP-30), for chat hosts and OpenAI's directory. */
export interface RemoteMcpFeature {
  /** On once WP-30's server is live at `url`. */
  readonly enabled: boolean;
  readonly owner: "WP-30";
  /** Its Streamable HTTP endpoint (HTTPS); required when enabled. */
  readonly url?: string;
  /**
   * The service's privacy policy (HTTPS); required when enabled. Anthropic's directory asks for
   * one from a plugin that connects to a remote server, and OpenAI's shows it.
   */
  readonly privacyPolicyUrl?: string;
  /**
   * Whether the hosted service at `url` is in beta: until its paid plans are generally available
   * (WP-26). The one switch for the label: the registry's listing (`tools/registry/check.ts`) and
   * every place the docs site names the hosted service, its sidebar among them (the list in
   * `tools/test/registry.test.ts`), say "beta" exactly while it is on, so taking it off lists
   * every place the label comes off.
   */
  readonly beta: boolean;
}

/**
 * A second build of the plugin for Claude's plugin directory (MT-07): the folder
 * `claude-directory/` beside the full plugin in the same repository, holding the Skill (its
 * examples as Markdown) and the remote MCP server and nothing the directory refuses from an
 * organization that isn't verified (no local server, only Markdown, text, JSON, YAML and images).
 * The plugin's root stays byte for byte as it is without it.
 */
export interface ClaudeDirectoryFeature {
  readonly enabled: boolean;
  readonly owner: "MT-07";
  /**
   * The folder Skill's `compatibility` field, which names both ways in: a shell that runs `mostra`,
   * or Mostra's tools from a connector, the only way in on the Claude apps. The repository's Skill
   * keeps its own.
   */
  readonly compatibility: string;
}

/** The plugin's features. */
export interface PluginFeatures {
  readonly localMcp: LocalMcpFeature;
  readonly remoteMcp: RemoteMcpFeature;
  readonly claudeDirectory: ClaudeDirectoryFeature;
}

/** Everything a harness or directory shows about the plugin. */
export interface PluginDefinition {
  /** The plugin's name in every harness and directory (D147: `mostra`). */
  readonly name: string;
  readonly displayName: string;
  /** One sentence: what it does and when an agent uses it. */
  readonly description: string;
  /** A few sentences for directories that show more. */
  readonly longDescription: string;
  readonly author: { readonly name: string; readonly url: string };
  readonly homepage: string;
  /** Where people read how to use it, and where they report a problem (directory listings). */
  readonly documentationUrl: string;
  readonly supportUrl: string;
  /** The plugin's own repository (D147): the generated tree is its whole content. */
  readonly repository: string;
  /** `owner/name` of that repository, for install commands. */
  readonly repositorySlug: string;
  readonly license: "Apache-2.0";
  readonly keywords: readonly string[];
  /** OpenAI's marketplace and directory category. */
  readonly category: string;
  /** Prompts OpenAI's apps offer as starters. */
  readonly defaultPrompts: readonly string[];
  /** The skills the plugin carries, each a real copy of `skills/<name>/`. */
  readonly skills: readonly string[];
  /**
   * The listing icon, a square PNG of 512 to 2048 px under 2 MB, as a path in this repository.
   * Anthropic's directory takes the icon of a plugin's first submission and never changes it, so
   * it is set before the first submission and kept.
   */
  readonly icon?: string;
  readonly features: PluginFeatures;
}

export const PLUGIN: PluginDefinition = {
  name: "mostra",
  displayName: "Mostra",
  description:
    "Communicate visually with the people you work for: write a React page, verify it, publish it behind a private link and get their answers back.",
  longDescription:
    "Mostra is the agent artifact runtime. Your agent writes an ordinary React page (questions, a choice between options, a plan to approve, a report, a dashboard), checks it in a headless browser, and publishes it on your machine behind a private link. People answer in the page; their answers are saved as they type and come back to the agent as results.",
  author: { name: "Mostra", url: "https://github.com/mostra-dev" },
  homepage: "https://docs.mostradev.com",
  documentationUrl: "https://docs.mostradev.com/guide",
  supportUrl: "https://github.com/mostra-dev/mostra/issues",
  repository: "https://github.com/mostra-dev/mostra-plugin",
  repositorySlug: "mostra-dev/mostra-plugin",
  license: "Apache-2.0",
  keywords: ["artifacts", "react", "forms", "dashboards", "review", "human-in-the-loop"],
  category: "Productivity",
  defaultPrompts: [
    "Ask me these questions as a Mostra page and wait for my answers.",
    "Show me the three designs side by side in Mostra so I can pick one.",
  ],
  skills: ["mostra"],
  // Mostra's app icon as published for web-app manifests (the blue square, the white m, the
  // answer dot), 512 px: the listing keeps the first submission's icon. The mark is Mostra's
  // trademark; Apache-2.0 grants no right to it (its section 6).
  icon: "tools/plugins/assets/icon.png",
  features: {
    localMcp: {
      enabled: true,
      owner: "WP-15",
      args: ["mcp", "--embedded"],
      // Started from Claude Code, Gemini CLI and Codex on each, harness-plugins.yml run 41637680175.
      verifiedOn: ["darwin", "linux", "win32"],
    },
    remoteMcp: {
      enabled: true,
      owner: "WP-30",
      url: "https://api.mostradev.com/mcp",
      privacyPolicyUrl: "https://mostradev.com/privacy",
      beta: true,
    },
    claudeDirectory: {
      enabled: true,
      owner: "MT-07",
      compatibility:
        "Needs a shell that runs `mostra` (or `npx` with Node.js 22.19 or later) on macOS, Linux or Windows, x64 or arm64, or Mostra's tools from a connector (`artifact_create` and the rest), which is the only way in on the Claude apps.",
    },
  },
};
