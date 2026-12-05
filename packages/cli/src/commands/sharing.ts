/**
 * `mostra share`: an artifact opened to people beyond this machine through a tunnel the daemon
 * runs (D47, D158): `--tailnet` (Tailscale Serve, inside your tailnet, with each person's
 * identity) or `--public` (a Cloudflare quick tunnel by default, or Tailscale Funnel with `--via
 * funnel`), whose link expires (1 hour by default, 7 days at most); or `--cloud` (D165 item 15),
 * hosted on a remote server this home signed in to, so the link works while this machine sleeps. The share lives in the
 * daemon, so the command returns at once with the link; `share stop` ends it and `share list`
 * shows what is shared. A client of `share/start`, `share/stop` and `share/list`.
 */
import {
  type CapabilityScope,
  type Share,
  type ShareVia,
  shareListMethod,
  shareStartMethod,
  shareStopMethod,
} from "@mostra/protocol";
import { type CommandDef, defineCommand } from "../command.ts";
import { EXIT } from "../exit.ts";
import { usage } from "../parse.ts";
import { arg, artifactRef, flag } from "./shared.ts";

const SHARE_ID = /^shr_[0-9A-HJKMNP-TV-Z]{26}$/;

/** How each tunnel is named in human output. */
const THROUGH: Readonly<Record<ShareVia, string>> = {
  tailnet: "Tailscale Serve, inside your tailnet",
  funnel: "Tailscale Funnel, public",
  cloudflare: "a Cloudflare quick tunnel, public",
  remote: "a remote server, hosted",
};

/**
 * What a tailnet viewer's device needs, found on a real tailnet in WP-13: the tailnet's access
 * policy must let them reach the share's two ports of this device, and their browser's traffic
 * must go through Tailscale (no private or secure DNS of its own, no split tunneling that leaves
 * the browser out).
 */
function tailnetReach(share: { readonly url?: string; readonly artifactOrigin?: string }): string {
  const port = (origin: string | undefined): string | undefined =>
    origin === undefined ? undefined : new URL(origin).port || "443";
  const ports = [port(share.url), port(share.artifactOrigin)].filter(
    (value): value is string => value !== undefined,
  );
  return `Viewers need this device's port${ports.length === 1 ? "" : "s"} ${ports.join(" and ")} allowed by the tailnet's access policy, and their browser's traffic sent through Tailscale.\n`;
}

/** One share as a line of human output. */
function line(share: Share): string {
  const until =
    share.state === "stopped"
      ? `stopped${share.stopReason ? ` (${share.stopReason})` : ""}`
      : share.expiresAt
        ? `until ${share.expiresAt}`
        : "no expiry";
  return `${share.shareId}  ${share.via}  ${share.hostname}  ${until}`;
}

/** `mostra share <artifact> --tailnet | --public`. */
export const shareCommand: CommandDef = defineCommand({
  path: ["share"],
  summary:
    "Open an artifact to people beyond this machine: inside your tailnet, publicly with a link that expires, or hosted on a server.",
  args: [
    { name: "artifact", summary: "The artifact: its source path or its ID." },
    {
      name: "server",
      summary: "With --cloud: the server's address. Default: the server signed in to last.",
      optional: true,
    },
  ],
  flags: [
    {
      name: "cloud",
      kind: "boolean",
      summary:
        "Host it on a remote server you signed in to with mostra login: the link keeps working while this machine sleeps.",
    },
    {
      name: "tailnet",
      kind: "boolean",
      summary:
        "Share inside your tailnet through Tailscale Serve; each viewer is their tailnet identity.",
    },
    {
      name: "public",
      kind: "boolean",
      summary: "Share publicly: anyone with the link can open it until it expires.",
    },
    {
      name: "via",
      kind: "string",
      value: "<tunnel>",
      choices: ["cloudflare", "funnel"],
      default: "cloudflare",
      summary:
        "The public tunnel: a Cloudflare quick tunnel (no account), or Tailscale Funnel (shows your device's tailnet name).",
    },
    {
      name: "ttl",
      kind: "duration",
      value: "<d>",
      summary: "How long the link works, such as 30m or 24h. Public: 1h by default, 7d at most.",
    },
    {
      name: "scope",
      kind: "list",
      value: "<a,b>",
      summary: "The link's scopes: view, draft, submit, review, signal, action:*. Default: all.",
    },
    {
      name: "viewer",
      kind: "string",
      value: "<ref>",
      summary:
        "The person the link is for, by your own stable key for them; without it, each link is a viewer of its own.",
    },
    {
      name: "viewer-name",
      kind: "string",
      value: "<name>",
      summary: "The display name of --viewer.",
    },
    {
      name: "respondent",
      kind: "list",
      value: "<ref,…>",
      summary:
        "With --cloud, the people you expect answers from, by your own key for each: each gets a personal link (mostra roster).",
    },
    {
      name: "keep-hosted-state",
      kind: "boolean",
      summary:
        "With --cloud, keep the shared state the hosted copy already holds instead of carrying this home's there.",
    },
    {
      name: "request-id",
      kind: "string",
      value: "<id>",
      summary: "Make a retried share return the same share instead of opening another.",
    },
  ],
  output: { type: "ShareStartResult", topic: "cli" },
  exits: [EXIT.failure, EXIT.environment],
  example: "share ./sidebar-review --cloud",
  notes: [
    'A page several people answer takes one answer from each with submission: { policy: "once", scope: "per-viewer" } in its defineArtifact, or rounds with { policy: "epochs" }; under once for the whole page, the first answer closes it for everyone.',
  ],
  async run(context) {
    const artifact = artifactRef(arg(context, "artifact"), context.cwd);
    const tailnet = context.flags["tailnet"] === true;
    const publicly = context.flags["public"] === true;
    const cloud = context.flags["cloud"] === true;
    if ([tailnet, publicly, cloud].filter(Boolean).length !== 1)
      throw usage("Give one of --tailnet, --public or --cloud.");
    const viaFlag = flag(context, "via");
    if (viaFlag !== undefined && !publicly)
      throw usage("--via chooses a public tunnel: add --public.");
    const server = context.args["server"];
    if (server !== undefined && !cloud) throw usage("A server names where --cloud hosts it.");
    const via: ShareVia = cloud
      ? "remote"
      : tailnet
        ? "tailnet"
        : viaFlag === "funnel"
          ? "funnel"
          : "cloudflare";
    const ttl = flag(context, "ttl");
    const scopes = context.flags["scope"] as readonly string[] | undefined;
    const viewerRef = flag(context, "viewer");
    const viewerName = flag(context, "viewer-name");
    const requestId = flag(context, "request-id");
    if (viewerName !== undefined && viewerRef === undefined)
      throw usage("--viewer-name needs --viewer.");
    const respondents = context.flags["respondent"] as readonly string[] | undefined;
    if (respondents !== undefined && !cloud) {
      throw usage(
        "--respondent names people on a hosted share: add --cloud, or use mostra roster add.",
      );
    }
    if (respondents !== undefined && viewerRef !== undefined) {
      throw usage("Give --viewer for one person's link, or --respondent for each one's: not both.");
    }
    const keepHosted = context.flags["keep-hosted-state"] === true;
    if (keepHosted && !cloud) throw usage("--keep-hosted-state is for a share with --cloud.");
    const share = await context.call(shareStartMethod, {
      artifact,
      via,
      ...(typeof server === "string" ? { server: server.replace(/\/+$/, "") } : {}),
      ...(ttl !== undefined ? { ttl: ttl as `${number}${"s" | "m" | "h" | "d"}` } : {}),
      ...(scopes !== undefined ? { scopes: scopes as CapabilityScope[] } : {}),
      ...(viewerRef !== undefined
        ? { viewer: { ref: viewerRef, ...(viewerName !== undefined ? { name: viewerName } : {}) } }
        : {}),
      ...(respondents !== undefined ? { respondents: respondents.map((ref) => ({ ref })) } : {}),
      ...(keepHosted ? { state: "hosted" as const } : {}),
      // The tunnel tool is looked for on this command's PATH too, not only the one Mostra's
      // background process started with (#319).
      ...(via === "cloudflare" && process.env["PATH"] ? { searchPath: process.env["PATH"] } : {}),
      ...(requestId !== undefined ? { requestId } : {}),
    });
    context.record({ event: "share.done", fields: { kind: via } });
    // What the instance says about who can reach the page (a one-answer page shared, MT-09).
    for (const warning of share.warnings ?? []) context.warn(warning);
    const personal = (share.respondents ?? []).map((entry) => `${entry.ref}  ${entry.link.url}\n`);
    const until = share.expiresAt ? `until ${share.expiresAt}` : "until you stop it";
    // A hosted page keeps working while this machine sleeps: its answers wait for it (D165).
    return {
      result: share,
      human: `${share.url}\nShared through ${THROUGH[via]}, ${until}.\n${via === "tailnet" ? tailnetReach(share) : ""}${personal.length > 0 ? `Personal links:\n${personal.join("")}` : ""}Stop it with: mostra share stop ${share.shareId}\n`,
    };
  },
});

/** `mostra share stop <artifact|shareId>`. */
export const shareStopCommand: CommandDef = defineCommand({
  path: ["share", "stop"],
  summary:
    "Stop a share, or every share of an artifact: its link stops working and its tunnel closes.",
  args: [{ name: "target", summary: "A share's ID (shr_…), or an artifact's source path or ID." }],
  flags: [],
  output: { type: "ShareStopResult", topic: "cli" },
  exits: [EXIT.failure, EXIT.environment],
  example: "share stop ./sidebar-review",
  async run(context) {
    const target = arg(context, "target");
    const result = await context.call(
      shareStopMethod,
      SHARE_ID.test(target) ? { shareId: target } : { artifact: artifactRef(target, context.cwd) },
    );
    return {
      result,
      human:
        result.stopped.length === 0
          ? "Nothing was shared.\n"
          : result.stopped.map((share) => `Stopped ${share.shareId}\n`).join(""),
    };
  },
});

/** `mostra share list [artifact] [--all]`. */
export const shareListCommand: CommandDef = defineCommand({
  path: ["share", "list"],
  summary: "List the active shares, of every artifact or of one; --all adds the ones that ended.",
  args: [
    {
      name: "artifact",
      summary: "Only this artifact's shares: its source path or ID.",
      optional: true,
    },
  ],
  flags: [{ name: "all", kind: "boolean", summary: "Also list shares that ended, and why." }],
  output: { type: "ShareListResult", topic: "cli" },
  exits: [EXIT.failure],
  example: "share list --all",
  async run(context) {
    const given = context.args["artifact"];
    const result = await context.call(shareListMethod, {
      ...(typeof given === "string" ? { artifact: artifactRef(given, context.cwd) } : {}),
      ...(context.flags["all"] === true ? { all: true } : {}),
    });
    return {
      result,
      human:
        result.shares.length === 0
          ? "Nothing is shared.\n"
          : `${result.shares.map((share) => line(share)).join("\n")}\n`,
    };
  },
});
