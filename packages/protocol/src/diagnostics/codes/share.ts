/**
 * Diagnostic codes of the SHARE area.
 */
import type { AreaCatalog } from "../spec.ts";

/** The codes of the SHARE area, in the order they were added. */
export const shareDiagnosticCodes = [
  "MOSTRA_SHARE_TOOL_MISSING",
  "MOSTRA_SHARE_TOOL_NOT_READY",
  "MOSTRA_SHARE_NOT_ENABLED",
  "MOSTRA_SHARE_PORTS_EXHAUSTED",
  "MOSTRA_SHARE_TUNNEL_FAILED",
  "MOSTRA_SHARE_NOT_FOUND",
  "MOSTRA_SHARE_TTL_INVALID",
  "MOSTRA_SHARE_LINKS_LOCAL",
  "MOSTRA_SHARE_VISITOR_CONTINUED",
  "MOSTRA_SHARE_VISITOR_HIDDEN",
  // gen:codes
] as const;

/** The codes of the SHARE area. */
export type ShareDiagnosticCode = (typeof shareDiagnosticCodes)[number];

/** The SHARE area's catalog entries. */
export const shareDiagnostics: AreaCatalog<ShareDiagnosticCode> = {
  MOSTRA_SHARE_TOOL_MISSING: {
    severity: "error",
    phase: "host",
    title: "Sharing tool not installed",
    hint: "Install the tool the message names, then run the share again.",
    docs: {
      explanation:
        "A share drives a tunnel tool installed on this machine: `tailscale` for tailnet and Funnel shares, `cloudflared` for Cloudflare quick tunnels. Mostra never bundles or downloads them; it found none where it looks (`PATH`, the tool's usual install locations, or `MOSTRA_TAILSCALE` and `MOSTRA_CLOUDFLARED`). The message says how to install it on this system.",
      fix: "Install the tool (Tailscale from tailscale.com/download, `cloudflared` from Cloudflare's downloads or a package manager), or point `MOSTRA_TAILSCALE` or `MOSTRA_CLOUDFLARED` at it, then share again.",
    },
  },
  MOSTRA_SHARE_TOOL_NOT_READY: {
    severity: "error",
    phase: "host",
    title: "Sharing tool not ready",
    hint: "Do what the message says to the tool, then run the share again.",
    docs: {
      explanation:
        "The tunnel tool is installed but can't serve yet: Tailscale isn't running or isn't signed in to a tailnet, or `cloudflared` exited before it opened a tunnel. The message quotes what the tool reported.",
      fix: "Start Tailscale and sign in (`tailscale up`), or check that `cloudflared` runs and this machine reaches Cloudflare, then share again.",
    },
  },
  MOSTRA_SHARE_NOT_ENABLED: {
    severity: "error",
    phase: "host",
    title: "Sharing not enabled on the tailnet",
    hint: "Open the address in the message as the tailnet's admin to turn the feature on, then run the share again.",
    docs: {
      explanation:
        "Tailscale Serve needs HTTPS certificates turned on for the tailnet, and Funnel needs the Funnel permission for this device. Tailscale refused the share and gave an address where an admin of the tailnet turns the feature on; the message carries it.",
      fix: "Open the address as an admin of the tailnet and approve, then share again. Without admin rights, ask the tailnet's admin, or share publicly through a Cloudflare quick tunnel (`mostra share <artifact> --public`).",
    },
  },
  MOSTRA_SHARE_PORTS_EXHAUSTED: {
    severity: "error",
    phase: "host",
    title: "No tunnel port free",
    hint: "Stop a share you no longer need (`mostra share list`, then `mostra share stop <share>`), or share through a Cloudflare quick tunnel.",
    docs: {
      explanation:
        "Tailscale Funnel listens only on ports 443, 8443 and 10000 of a device: Mostra gives 443 to the shell and the other two to one artifact each, so at most two artifacts are shared through Funnel at once. A port is also unavailable when this device's own Serve or Funnel configuration already uses it.",
      fix: "Stop one of the Funnel shares, free the port in Tailscale's own configuration, or share this artifact through a Cloudflare quick tunnel.",
    },
  },
  MOSTRA_SHARE_TUNNEL_FAILED: {
    severity: "error",
    phase: "host",
    title: "Tunnel failed",
    hint: "Run the share again; if it fails the same way, check the tool's message and this machine's network.",
    docs: {
      explanation:
        "The tunnel tool started but didn't serve within its time, or stopped: the message quotes what it reported. A share whose tunnel ends and can't be set up again stops, and `mostra share list` shows why; a Cloudflare quick tunnel can't keep its address, so its share ends with it.",
      fix: "Share again for a new link. A tailnet or Funnel share keeps its address across restarts of its tunnel; a Cloudflare quick tunnel gets a new one each time.",
    },
  },
  MOSTRA_SHARE_NOT_FOUND: {
    severity: "error",
    phase: "host",
    title: "Unknown share",
    hint: "List the home's shares with `mostra share list` and name one of them.",
    docs: {
      explanation: "No share of this home has the ID given, or the artifact has no share.",
      fix: "Use a share ID from `mostra share list`.",
    },
  },
  MOSTRA_SHARE_TTL_INVALID: {
    severity: "error",
    phase: "host",
    title: "Share lifetime refused",
    hint: "Give a public share a lifetime of at most 7 days, such as `--ttl 24h`.",
    docs: {
      explanation:
        "A public share (Funnel or Cloudflare) admits anyone holding its link, so it lasts 1 hour unless `ttl` says otherwise, and at most 7 days. Tailnet shares have no limit.",
      fix: "Use a `ttl` of 7 days or less, and share again when it ends, or share inside the tailnet.",
    },
  },
  MOSTRA_SHARE_LINKS_LOCAL: {
    severity: "warning",
    phase: "host",
    title: "Links that open only on this computer",
    hint: "To reach people elsewhere, share the page first (mostra share <artifact> --cloud --respondent <ref>, or --tailnet or --public); to keep these links working, run mostra daemon install.",
    docs: {
      explanation:
        "A link Mostra mints for this home (`publish`, `roster add`, `open --new`) is on this computer's own address (`127.0.0.1`), so it opens only in a browser on this computer. Sent to someone else, it opens nothing. A link also answers only while Mostra runs here: without a login service, Mostra's background process stops after 30 idle minutes, and its links refuse connections until a `mostra` command starts it again.",
      fix: "For people on other computers, share the page, which gives links they can open: `mostra share <artifact> --cloud --respondent ada,ben` (each person's own link on a Mostra server), or `--tailnet` or `--public` for a tunnel. To keep this computer's links answering, run `mostra daemon install`, which keeps Mostra running as a login service.",
    },
  },
  MOSTRA_SHARE_VISITOR_CONTINUED: {
    severity: "warning",
    phase: "host",
    title: "A share continues an earlier link's person",
    hint: "Give this link to the person who used the page's last link, not someone else: it opens their comments and unsent answers. For someone else, share with --viewer <their name>.",
    docs: {
      explanation:
        "A public link (`--public`) that names no person acts as whoever opens it, and keeps their comments and unsent answers under that identity. When Mostra restarts, a quick tunnel's address ends with it, so Mostra sets each such link up again at a new address, as the same person, and the next `mostra share` of the page returns it. A link that ended at a restart and couldn't be set up again is continued the same way by the next public share of the page, when it is the page's last link, the only one waiting, its time hasn't run out and someone opened it. Mostra reports this so the new link reaches the same person: whoever opens it sees that person's comments and unsent answers.",
      fix: "Send the link to the person who used the earlier one. To share the page with someone else instead, give them their own identity: `mostra share <page> --public --viewer <their name>`.",
    },
  },
  MOSTRA_SHARE_VISITOR_HIDDEN: {
    severity: "warning",
    phase: "host",
    title: "An earlier link's person is out of sight",
    hint: "To give that person a link that keeps their comments and unsent answers, share again with --viewer and the reference this warning names.",
    docs: {
      explanation:
        "Each public link that names no person (`--viewer`) is a person of its own, whose comments and unsent answers belong to that link's identity. A new link without `--viewer` is a new person, who sees none of them. Mostra reports this when an earlier public link of the page has ended (it was stopped, it expired, or it couldn't be continued) and its person has comments or unsent answers: nothing is lost, but whoever opens the new link won't see them.",
      fix: "To give that person their comments and answers back, share the page again with the reference the warning names: `mostra share <page> --public --viewer link:tok_…`. To give one person one identity across links from the start, share with `--viewer <name>` each time.",
    },
  },
  // gen:entries
};
