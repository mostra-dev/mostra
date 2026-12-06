/**
 * The remote server's configuration (INTERFACES §18.1): a JSON file (`--config`) and
 * `MOSTRA_SERVER_<KEY>` variables, read before the server serves anything. A configuration it
 * can't use stops it, naming the key (`MOSTRA_REMOTE_CONFIG_INVALID`). Domains are configuration,
 * never code (D137, D165 item 0a): the dossier and this code name only `example` hosts.
 */
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { createDiagnostic, Duration, RpcError } from "@mostra/protocol";
import { safeHref } from "@mostra/themes";
import * as z from "zod";
import type { AppearanceConfig } from "../gateway/index.ts";
import type { Environment } from "../log.ts";
import { validProxies } from "./clients.ts";

/** A rate: `count` per `per` (a duration such as `1m`, as links' lifetimes are written). */
const RateSchema: z.ZodType<Rate> = z.object({
  count: z.int().min(1),
  per: Duration,
});

/** A host name a link can use: lower-case labels of letters, digits and hyphens. */
const HostName: z.ZodString = z
  .string()
  .regex(
    /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(:\d{1,5})?$/,
    {
      message: "must be a lower-case host name, with a port only for a local test",
    },
  );

/**
 * An origin the server is reached at: `https:`, or `http:` for loopback and `*.localhost` (tests
 * and a self-hoster's first run).
 */
const Origin: z.ZodType<string> = z.string().refine(
  (value) => {
    try {
      const url = new URL(value);
      if (url.origin !== value) return false;
      if (url.protocol === "https:") return true;
      return (
        url.protocol === "http:" &&
        (url.hostname === "127.0.0.1" ||
          url.hostname === "localhost" ||
          url.hostname.endsWith(".localhost") ||
          url.hostname === "[::1]")
      );
    } catch {
      return false;
    }
  },
  { message: "must be an https: origin (http: only on loopback), with no path" },
);

/**
 * A name or a short line a server's pages show (D171): 1 to 64 characters with no control,
 * format or separator characters, as `verifierLabel` holds labels, so one can't read as another.
 */
const PageName: z.ZodType<string> = z
  .string()
  .min(1)
  .max(64)
  .refine((value) => value.trim() !== "" && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value), {
    message: "must be 1 to 64 characters with no control or format characters",
  });

/** A rate limit: `count` per `per`. */
export interface Rate {
  readonly count: number;
  readonly per: string;
}

/** The `bounds` section of the server's configuration, as written: every key optional. */
export interface BoundsConfig {
  /** Draft bytes one hosted artifact holds across all its viewers. Default 256 MiB. */
  readonly draftBytesPerArtifact?: number | undefined;
  /** Bytes one hosted home's ledger holds before it takes nothing new. Default 2 GiB. */
  readonly ledgerBytesPerHome?: number | undefined;
  /**
   * New anonymous viewers one client address makes on one hosted route. Default 300 an hour.
   * Past it a visitor still views the page, but is counted as no new viewer and keeps no new draft.
   */
  readonly newAnonymousViewers?: Rate | undefined;
  /** Comment threads one artifact holds. Default 2,000. */
  readonly threadsPerArtifact?: number | undefined;
  /** Bytes of comments (their text and anchors) one artifact holds. Default 64 MiB. */
  readonly commentBytesPerArtifact?: number | undefined;
  /** Bytes of one comment's crop, a PNG the server decodes and checks. Default 2 MiB. */
  readonly cropBytes?: number | undefined;
  /** Live sources one view follows at once, of those its version declares. Default 64. */
  readonly liveKeysPerView?: number | undefined;
  /** Open bindings one account holds at once. Default 8. */
  readonly bindingsPerAccount?: number | undefined;
  /**
   * Bytes of one binding message, whole. Default 32 MiB: a relayed run's result batch may be 16 MiB
   * (D131) before its message's envelope and escaping.
   */
  readonly bindingFrameBytes?: number | undefined;
  /** Bytes of an authorization request's `state`. Default 512. */
  readonly oauthStateBytes?: number | undefined;
  /** Device codes one client address starts. Default 10 a minute. */
  readonly deviceCodesPerIp?: Rate | undefined;
  /** Device codes waiting for approval on the whole server. Default 1,000. */
  readonly deviceCodesLive?: number | undefined;
  /** Wrong device codes one client address, or one signed-in account, enters. Default 10 in 10 minutes. */
  readonly deviceCodeGuesses?: Rate | undefined;
  /** Wrong link secrets one client address presents for one route. Default 30 a minute. */
  readonly wrongSecrets?: Rate | undefined;
  /** How long an answer may wait for its reader before the connection is dropped. Default 30 s. */
  readonly slowReaderSeconds?: number | undefined;
  /** Unsent bytes one client address's answers may hold together. Default 64 MiB. */
  readonly pendingBytesPerClient?: number | undefined;
  /** MCP requests one account has open at once, streams included. Default 16. */
  readonly mcpRequestsPerAccount?: number | undefined;
}

/** An identity provider sign-in goes through (§18.5); WP-30 adds `oidc` and `github`. */
export interface IdentityProviderConfig {
  readonly id: string;
  readonly kind: "development" | "oidc" | "github";
  readonly label?: string | undefined;
  /** Its sign-in button's own words, in place of "Continue with" and its label (MT-09). */
  readonly button?: string | undefined;
  readonly issuer?: string | undefined;
  readonly clientId?: string | undefined;
  readonly clientSecretFile?: string | undefined;
  /**
   * An `oidc` provider's ID-token claims that go into `SignInIdentity.facts` under their own names,
   * when present (a Google Workspace account's domain, `hd`): at most 8 short names (MT-03).
   */
  readonly claims?: string[] | undefined;
}

/**
 * The label a configured provider's verified names carry on a hosted page's sender line ("verified
 * with GitHub"): its `label`, else GitHub's name or its ID; none for the development provider, which
 * takes the typed name on trust (D161). Recorded on each identity the provider links (MT-03).
 */
export function configuredVerifier(provider: IdentityProviderConfig): string | undefined {
  if (provider.kind === "development") return undefined;
  return verifierLabel(provider.label ?? (provider.kind === "github" ? "GitHub" : provider.id));
}

/**
 * A provider's button words as the sign-in page may show them (an operator's request 19, MT-09): the
 * same rule as a verifier's label (`verifierLabel`); anything else is no words, and the button
 * reads "Continue with" and the label.
 */
export function buttonWords(text: unknown): string | undefined {
  return verifierLabel(text);
}

/** The rule `verifierLabel` holds, as a configuration's refusal states it. */
export const SHOWN_WORDS_RULE =
  "must be 1 to 64 characters, at least one of them visible, with no control, format or line separator characters";

/** What shows nothing: spaces, default-ignorable code points (the Hangul fillers among them), marks, a blank Braille cell. */
const INVISIBLE = /[\s\p{Default_Ignorable_Code_Point}\p{M}\u2800]/gu;

/**
 * A verifier's label as the sender line may show it (MT-03, and its Opus review), and a provider's
 * label and button words as the sign-in page may (MT-09): text of 1 to 64 characters (code points),
 * at least one of them visible (the review of #357, finding 3), with no control, format
 * (bidirectional overrides, zero-width joiners), line or paragraph separator characters, which
 * could make one label read as another's ("verified with GitHub" from reversed text); anything
 * else is no label.
 */
export function verifierLabel(label: unknown): string | undefined {
  if (typeof label !== "string") return undefined;
  if ([...label].length > 64 || label.replace(INVISIBLE, "") === "") return undefined;
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(label)) return undefined;
  return label;
}

/**
 * A Client ID Metadata Document client the server's operator vouches for (MT-05): the consent page
 * names it by `name`, as the server's own, never "unverified". Its redirect URIs still come from its
 * document, and consent is still asked once per account.
 */
export interface OperatorClient {
  /** The client's ID: its metadata document's `https:` URL, exactly as the client sends it. */
  readonly clientId: string;
  /** What the consent page calls it. */
  readonly name: string;
}

/**
 * A client ID that names a metadata document (`https:` with a path and no fragment, on a name: a
 * document is never fetched from an address, MT-05's review), written as the URL normalizes it
 * (a lower-case host, no default port, no `.` or `..`), since a client's `client_id` is matched
 * with it once normalized.
 */
const MetadataClientId: z.ZodType<string> = z.string().refine(
  (value) => {
    try {
      const url = new URL(value);
      return (
        url.href === value &&
        url.protocol === "https:" &&
        url.pathname.length > 1 &&
        url.hash === "" &&
        isIP(url.hostname.replace(/^\[|\]$/g, "")) === 0
      );
    } catch {
      return false;
    }
  },
  {
    message:
      "must be a metadata document's https: URL on a host name, with a path, written in its normal form",
  },
);

/** Claim names that would reach an object's prototype rather than a key of its own. */
const RESERVED_CLAIMS = new Set(["__proto__", "constructor", "prototype"]);

/** The configuration a remote server runs with (INTERFACES §18.1). */
export interface RemoteServerConfig {
  readonly apiOrigin: string;
  readonly domains: { readonly active: string; readonly spares?: string[] | undefined };
  readonly scheme?: "https" | "http" | undefined;
  readonly trustedProxies?: string[] | undefined;
  readonly identityProviders?: IdentityProviderConfig[] | undefined;
  readonly rateLimits?:
    | {
        readonly perIp?:
          | { readonly submissions?: Rate | undefined; readonly requests?: Rate | undefined }
          | undefined;
        readonly perLink?:
          | { readonly submissions?: Rate | undefined; readonly relayedRuns?: Rate | undefined }
          | undefined;
        readonly ipv6Prefix?: number | undefined;
      }
    | undefined;
  readonly ledger?: { readonly walAutocheckpoint?: number | undefined } | undefined;
  readonly relay?:
    | {
        readonly waitingRunsPerArtifact?: number | undefined;
        readonly drainPerSecond?: number | undefined;
        /**
         * How long a chat app's authoring request waits for a machine the operator says is starting
         * (`authoring.prepare`, MT-09), whatever it asks: 0 to 60,000 ms, 30,000 by default; 0
         * waits never, answering busy at once.
         */
        readonly authoringWaitMs?: number | undefined;
      }
    | undefined;
  readonly homes?: { readonly idleCloseMinutes?: number | undefined } | undefined;
  readonly framing?: { readonly frameAncestors: "'none'" } | undefined;
  readonly operator?: string | undefined;
  /**
   * How each chat host shows pages and what a quota message there may say (D160), by the host
   * name its OAuth client redirects to (`claude.ai`); the operator's `policy.chatHost` answers
   * first.
   */
  readonly chatHosts?: Record<string, unknown> | undefined;
  /** The operator's own clients, named as the server's own on the consent page (MT-05). */
  readonly operatorClients?: OperatorClient[] | undefined;
  /** How the server's own pages look and name themselves (D171). */
  readonly appearance?: AppearanceConfig | undefined;
  /**
   * The operator's metering (MT-06): how long a window of counters lasts, in seconds. A length
   * that divides an hour, at most 3,600, 60 by default; windows start on its multiples since the
   * epoch.
   */
  readonly metering?: { readonly windowSeconds?: number | undefined } | undefined;
  /**
   * What the server holds and does for anyone, at most (MT-08): each bound a setting with a
   * documented default (`bounds.ts`), whatever an operator allows an account.
   */
  readonly bounds?: BoundsConfig | undefined;
}

/** A whole number of bytes, at least one kibibyte. */
const Bytes = z.int().min(1024);

/** The schema of {@link RemoteServerConfig}. */
const Config: z.ZodType<RemoteServerConfig> & { readonly shape: Record<string, unknown> } =
  z.strictObject({
    apiOrigin: Origin,
    domains: z.strictObject({
      active: HostName,
      spares: z.array(HostName).optional(),
    }),
    /**
     * The scheme the user-content domain is served on: `https` behind a TLS terminator, `http`
     * for a loopback test. Default `https`.
     */
    scheme: z.enum(["https", "http"]).optional(),
    trustedProxies: z.array(z.string()).optional(),
    identityProviders: z
      .array(
        z.strictObject({
          id: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
          kind: z.enum(["development", "oidc", "github"]),
          label: z.string().min(1).optional(),
          button: z
            .string()
            .refine((text) => buttonWords(text) !== undefined, {
              message: SHOWN_WORDS_RULE,
            })
            .optional(),
          issuer: z.string().optional(),
          clientId: z.string().optional(),
          clientSecretFile: z.string().optional(),
          claims: z
            .array(
              z
                .string()
                .regex(/^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$/, {
                  message: "must be claim names of at most 64 letters, digits and `_.:-`",
                })
                .refine((name) => !RESERVED_CLAIMS.has(name), {
                  message: "can't name `__proto__`, `constructor` or `prototype`",
                }),
            )
            .min(1)
            .max(8)
            .optional(),
        }),
      )
      .optional(),
    rateLimits: z
      .strictObject({
        perIp: z
          .strictObject({ submissions: RateSchema.optional(), requests: RateSchema.optional() })
          .optional(),
        perLink: z
          .strictObject({ submissions: RateSchema.optional(), relayedRuns: RateSchema.optional() })
          .optional(),
        ipv6Prefix: z.int().min(1).max(128).optional(),
      })
      .optional(),
    ledger: z.strictObject({ walAutocheckpoint: z.int().min(0).optional() }).optional(),
    relay: z
      .strictObject({
        waitingRunsPerArtifact: z.int().min(1).optional(),
        drainPerSecond: z.number().positive().optional(),
        authoringWaitMs: z.int().min(0).max(60_000).optional(),
      })
      .optional(),
    homes: z.strictObject({ idleCloseMinutes: z.number().positive().optional() }).optional(),
    framing: z.strictObject({ frameAncestors: z.literal("'none'") }).optional(),
    operator: z.string().optional(),
    // Read as openly as before (D32): `chat-hosts.ts` uses the entries it can and logs the rest.
    chatHosts: z.record(z.string(), z.unknown()).optional(),
    metering: z
      .strictObject({
        windowSeconds: z
          .int()
          .min(60)
          .max(3_600)
          .refine((seconds) => seconds % 60 === 0 && 3_600 % seconds === 0, {
            message:
              "must be whole minutes that divide an hour (60, 120, 180, 240, 300, 360, 600, 720, 900, 1200, 1800 or 3600)",
          })
          .optional(),
      })
      .optional(),
    bounds: z
      .strictObject({
        draftBytesPerArtifact: Bytes.optional(),
        ledgerBytesPerHome: Bytes.optional(),
        newAnonymousViewers: RateSchema.optional(),
        threadsPerArtifact: z.int().min(1).optional(),
        commentBytesPerArtifact: Bytes.optional(),
        cropBytes: Bytes.optional(),
        liveKeysPerView: z.int().min(1).max(4096).optional(),
        bindingsPerAccount: z.int().min(1).optional(),
        bindingFrameBytes: Bytes.max(256 * 1024 * 1024).optional(),
        oauthStateBytes: z
          .int()
          .min(64)
          .max(64 * 1024)
          .optional(),
        deviceCodesPerIp: RateSchema.optional(),
        deviceCodesLive: z.int().min(1).optional(),
        deviceCodeGuesses: RateSchema.optional(),
        wrongSecrets: RateSchema.optional(),
        slowReaderSeconds: z.int().min(1).max(3_600).optional(),
        pendingBytesPerClient: Bytes.optional(),
        mcpRequestsPerAccount: z.int().min(1).optional(),
      })
      .optional(),
    operatorClients: z
      .array(z.strictObject({ clientId: MetadataClientId, name: PageName }))
      .min(1)
      .max(16)
      .optional(),
    appearance: z
      .strictObject({
        theme: z.enum(["studio", "mostra"]).optional(),
        name: PageName.nullable().optional(),
        logo: z
          .strictObject({
            file: z.string().regex(/\.(svg|png|webp)$/i, {
              message: "must be an .svg, .png or .webp file",
            }),
            alt: PageName,
            width: z.int().min(1).max(400),
            height: z.int().min(1).max(120),
          })
          .optional(),
        stageLine: PageName.optional(),
        default: z.enum(["system", "light", "dark"]).optional(),
        footer: z
          .array(
            z.strictObject({
              href: z.string().refine((href) => safeHref(href) !== undefined, {
                message: "must be an https: address or a path of this server",
              }),
              text: PageName,
            }),
          )
          .max(6)
          .optional(),
      })
      .optional(),
  });

/** The configuration keys, and the variable each also comes from. */
const KEYS = Object.keys(Config.shape) as (keyof RemoteServerConfig)[];

/** `apiOrigin` → `MOSTRA_SERVER_API_ORIGIN`. */
function variableOf(key: string): string {
  return `MOSTRA_SERVER_${key.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}`;
}

function invalid(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_REMOTE_CONFIG_INVALID", { message }));
}

/**
 * Reads the configuration: the file, then each `MOSTRA_SERVER_<KEY>` (a string for a string key,
 * JSON for the others) over it. Throws `MOSTRA_REMOTE_CONFIG_INVALID` naming the first key it
 * can't use.
 */
export function readServerConfig(file: string | undefined, env: Environment): RemoteServerConfig {
  let raw: Record<string, unknown> = {};
  if (file !== undefined) {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      throw invalid(
        `The configuration file ${file} can't be read (${(error as NodeJS.ErrnoException).code ?? "error"}).`,
      );
    }
    try {
      const parsed = JSON.parse(text) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("not an object");
      }
      raw = parsed as Record<string, unknown>;
    } catch {
      throw invalid(`The configuration file ${file} isn't a JSON object.`);
    }
  }
  for (const key of KEYS) {
    const variable = variableOf(key);
    const value = env[variable];
    if (value === undefined || value === "") continue;
    const stringKey = key === "apiOrigin" || key === "operator" || key === "scheme";
    if (stringKey) raw[key] = value;
    else {
      try {
        raw[key] = JSON.parse(value) as unknown;
      } catch {
        throw invalid(`${variable} isn't JSON.`);
      }
    }
  }
  const checked = Config.safeParse(raw);
  if (!checked.success) {
    const issue = checked.error.issues[0];
    const path = issue?.path.join(".") || "(configuration)";
    throw invalid(
      `The configuration key \`${path}\` can't be used: ${issue?.message ?? "invalid"}.`,
    );
  }
  const config = checked.data;
  const domains = [config.domains.active, ...(config.domains.spares ?? [])];
  const api = new URL(config.apiOrigin).host;
  if (domains.some((domain) => domain === api || api.endsWith(`.${domain}`))) {
    throw invalid(
      "The configuration key `apiOrigin` can't be on a user-content domain: sign-in and the binding live apart from tenant pages (D165 item 7).",
    );
  }
  const claimed = (config.identityProviders ?? []).findIndex(
    (provider) => provider.claims !== undefined && provider.kind !== "oidc",
  );
  if (claimed >= 0) {
    throw invalid(
      `The configuration key \`identityProviders.${claimed}.claims\` can't be used: only an \`oidc\` provider passes on its ID token's claims.`,
    );
  }
  const proxy = validProxies(config.trustedProxies ?? []);
  if (proxy !== undefined) {
    throw invalid(
      `The configuration key \`trustedProxies\` names ${JSON.stringify(proxy)}, which is neither an address nor a CIDR block.`,
    );
  }
  if (new Set(domains).size !== domains.length) {
    throw invalid("The configuration key `domains` names one domain twice.");
  }
  const clients = (config.operatorClients ?? []).map((client) => client.clientId);
  const twice = clients.findIndex((client, index) => clients.indexOf(client) !== index);
  if (twice >= 0) {
    throw invalid(
      `The configuration key \`operatorClients.${twice}.clientId\` names a client an earlier entry names.`,
    );
  }
  // A document on a user-content domain is a tenant's (or a hosted shell's own client): never one
  // the operator can vouch for (MT-05's review).
  const tenant = clients.findIndex((client) => {
    const host = new URL(client).host;
    return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
  });
  if (tenant >= 0) {
    throw invalid(
      `The configuration key \`operatorClients.${tenant}.clientId\` is on a user-content domain, whose pages are the tenants'.`,
    );
  }
  return config;
}
