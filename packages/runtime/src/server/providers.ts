/**
 * The remote server's identity providers (INTERFACES §18.5, D165 item 8): the sign-in port's
 * built-in adapters, configured in `identityProviders`, beside those an operator module supplies
 * (asked at every sign-in, so its set can change while the server runs, D167):
 *
 * - `oidc`: any OpenID Connect provider, by its issuer's discovery document; the authorization
 *   code flow with PKCE (S256) and a nonce, and the ID token checked (signature, issuer, audience,
 *   expiry, nonce) by `openid-client`; the claims its entry names (`claims`) go into `facts`.
 * - `github`: GitHub's OAuth web flow with PKCE and the scope `user:email` (read-only access to the
 *   account's addresses), then `GET /user` for the account's stable ID, its login and name, and for
 *   an operator's policy its age (`facts.createdAt`) and public counts (`facts.publicRepos`,
 *   `publicGists`, `followers`); and beside it `GET /user/emails` for the primary address GitHub
 *   marks verified, which the identity carries with `emailVerified: true` (MT-05).
 * - `development`: a page that asks for a name and trusts it, for tests and a self-hoster's first
 *   run; its names are never shown as verified.
 *
 * A provider's client secret is read from `clientSecretFile`, never from the configuration itself,
 * and is never logged.
 */
import { readFileSync } from "node:fs";
import { createDiagnostic, RpcError } from "@mostra/protocol";
import type {
  IdentityProvider,
  SignInContext,
  SignInIdentity,
  SignInPkce,
} from "@mostra/protocol/operator";
import * as oidc from "openid-client";
import type { Environment, Log } from "../log.ts";
import { configuredVerifier, type IdentityProviderConfig } from "./config.ts";

/** How long a provider's discovery, token exchange or user lookup may take. */
const PROVIDER_TIMEOUT_MS = 8_000;

/** GitHub's endpoints (VERIFIED_FACTS, WP-30, MT-05). */
const GITHUB = {
  authorize: "https://github.com/login/oauth/authorize",
  token: "https://github.com/login/oauth/access_token",
  user: "https://api.github.com/user",
  emails: "https://api.github.com/user/emails",
} as const;

/**
 * What the GitHub adapter asks for (MT-05): read-only access to the account's addresses, so the
 * identity can carry the primary one GitHub verified. GitHub shows it on its own consent screen.
 */
const GITHUB_SCOPE = "user:email";

/**
 * How long the address lookup may take. It runs beside `GET /user`, inside the provider's own
 * bound, so a slow answer gives no address rather than costing the person their sign-in.
 */
const GITHUB_EMAILS_TIMEOUT_MS = 3_000;

/**
 * How much of the sign-in's bound (8 s for a provider's whole answer, `authorize.ts`) the address
 * lookup may run into: it gives up half a second before it, however long GitHub's code exchange
 * took, so a slow exchange and a slow list together never cost the person their sign-in (the
 * Claude Opus review of MT-05).
 */
const GITHUB_CALLBACK_BUDGET_MS = PROVIDER_TIMEOUT_MS - 500;

/** The REST API version the adapter reads GitHub's answers in (VERIFIED_FACTS, MT-05). */
const GITHUB_API_VERSION = "2022-11-28";

/** The longest address an identity carries (`SignInIdentity.email`). */
const EMAIL_MAX = 320;

/** A built-in provider: the port's shape, its kind, and its verifier (all but `development`). */
export interface BuiltInProvider extends IdentityProvider {
  readonly kind: IdentityProviderConfig["kind"];
}

/** The `verifies` of a configured provider: the label its verified names carry, if any. */
function verifiesOf(config: IdentityProviderConfig): {
  readonly verifies?: { readonly label: string };
} {
  const label = configuredVerifier(config);
  return label === undefined ? {} : { verifies: { label } };
}

function invalid(message: string): RpcError {
  return new RpcError(createDiagnostic("MOSTRA_REMOTE_CONFIG_INVALID", { message }));
}

function secretOf(config: IdentityProviderConfig): string {
  if (config.clientSecretFile === undefined) {
    throw invalid(
      `The identity provider \`${config.id}\` needs \`clientSecretFile\`, a file holding its client secret.`,
    );
  }
  try {
    const secret = readFileSync(config.clientSecretFile, "utf8").trim();
    if (secret === "") throw new Error("empty");
    return secret;
  } catch {
    throw invalid(
      `The identity provider \`${config.id}\`'s \`clientSecretFile\` (${config.clientSecretFile}) can't be read, or is empty.`,
    );
  }
}

/** A fetch bounded in time, for a provider's own endpoints. */
async function timedFetch(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });
}

/** The longest a chosen claim's value may be, as JSON: a policy reads names, not documents. */
const CLAIM_MAX = 4_096;

/**
 * The ID token's claims a configuration chose (`claims`), as `facts` under their own names: each
 * one present whose value is JSON of at most 4 KiB (MT-03). A claim the token doesn't carry is left
 * out; with none chosen, nothing is added.
 */
function chosen(
  claims: Readonly<Record<string, unknown>>,
  names: readonly string[] | undefined,
): { readonly facts: Record<string, unknown> } | undefined {
  if (names === undefined) return undefined;
  const facts: Record<string, unknown> = {};
  for (const name of names) {
    if (!Object.hasOwn(claims, name)) continue;
    const value = claims[name];
    const text = JSON.stringify(value);
    if (text === undefined || text.length > CLAIM_MAX) continue;
    // A key of its own, whatever the name (`__proto__` would set the prototype by assignment).
    Object.defineProperty(facts, name, {
      value: JSON.parse(text) as unknown,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return Object.keys(facts).length > 0 ? { facts } : undefined;
}

/** The OpenID Connect adapter. Discovery happens at the first sign-in and is kept. */
function oidcProvider(config: IdentityProviderConfig, env: Environment): BuiltInProvider {
  if (config.issuer === undefined || config.clientId === undefined) {
    throw invalid(
      `The identity provider \`${config.id}\` (oidc) needs \`issuer\` and \`clientId\`.`,
    );
  }
  const secret = secretOf(config);
  const issuer = new URL(config.issuer);
  // A test provider on loopback speaks http; nothing else may.
  const insecure =
    issuer.protocol === "http:" &&
    env["MOSTRA_TEST_OIDC_INSECURE"] === "1" &&
    (issuer.hostname === "127.0.0.1" || issuer.hostname === "localhost");
  if (issuer.protocol !== "https:" && !insecure) {
    throw invalid(`The identity provider \`${config.id}\`'s \`issuer\` must be an https: URL.`);
  }
  let discovered: Promise<oidc.Configuration> | undefined;
  const configuration = (): Promise<oidc.Configuration> => {
    discovered ??= oidc
      .discovery(
        issuer,
        config.clientId as string,
        undefined,
        oidc.ClientSecretPost(secret),
        insecure ? { execute: [oidc.allowInsecureRequests], timeout: 8 } : { timeout: 8 },
      )
      .catch((error: unknown) => {
        discovered = undefined;
        throw error;
      });
    return discovered;
  };
  return {
    id: config.id,
    label: config.label ?? config.id,
    kind: "oidc",
    ...verifiesOf(config),
    async authorize(state: string, pkce: SignInPkce, context: SignInContext) {
      const url = oidc.buildAuthorizationUrl(await configuration(), {
        redirect_uri: context.redirectUri,
        scope: "openid email profile",
        state,
        nonce: context.nonce,
        code_challenge: pkce.challenge,
        code_challenge_method: "S256",
      });
      return url.href;
    },
    async callback(params, context) {
      const current = new URL(context.redirectUri);
      for (const [key, value] of Object.entries(params)) current.searchParams.set(key, value);
      const tokens = await oidc.authorizationCodeGrant(await configuration(), current, {
        pkceCodeVerifier: context.pkce.verifier,
        expectedState: context.state,
        expectedNonce: context.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims) throw new Error("The provider sent no ID token.");
      const name =
        typeof claims["name"] === "string"
          ? claims["name"]
          : typeof claims["preferred_username"] === "string"
            ? claims["preferred_username"]
            : undefined;
      const identity: SignInIdentity = {
        provider: config.id,
        subject: claims.sub,
        ...(typeof claims["email"] === "string" ? { email: claims["email"] } : {}),
        ...(typeof claims["email_verified"] === "boolean"
          ? { emailVerified: claims["email_verified"] }
          : {}),
        ...(name !== undefined ? { name } : {}),
        ...(chosen(claims, config.claims) ?? {}),
      };
      return identity;
    },
  };
}

/** A count GitHub gave, under its name in `facts`: a non-negative integer, or nothing. */
function count(name: string, value: unknown): Record<string, number> {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? { [name]: value as number } : {};
}

/**
 * Whether a token GitHub issued holds the address scope, from the `scope` its exchange answered
 * (comma-separated, normalized: `user` includes `user:email`). A person can grant less than the
 * adapter asks on GitHub's screen; an answer without `scope` is taken as granting what was asked.
 */
function grantsAddresses(scope: unknown): boolean {
  if (typeof scope !== "string") return true;
  const granted = scope.split(/[,\s]+/).filter((part) => part !== "");
  return granted.includes(GITHUB_SCOPE) || granted.includes("user");
}

/**
 * The primary address GitHub marks verified, from `GET /user/emails` (MT-05), or none: when the
 * token lacks the scope, GitHub answers otherwise than 200, the answer isn't the list it documents,
 * or it takes longer than {@link GITHUB_EMAILS_TIMEOUT_MS}. None of these fails the sign-in.
 */
async function verifiedPrimary(
  url: string,
  headers: Record<string, string>,
  provider: string,
  log: Log,
  deadline: number,
): Promise<string | undefined> {
  const left = Math.min(GITHUB_EMAILS_TIMEOUT_MS, deadline - Date.now());
  if (left <= 0) {
    log.warn("signin.github_emails_unavailable", { provider, reason: "timeout" });
    return undefined;
  }
  try {
    const answer = await fetch(`${url}?per_page=100`, {
      headers,
      signal: AbortSignal.timeout(left),
    });
    if (!answer.ok) {
      // Read to the end, so the connection is free for the next request.
      await answer.body?.cancel().catch(() => undefined);
      log.warn("signin.github_emails_unavailable", { provider, status: answer.status });
      return undefined;
    }
    const listed = (await answer.json()) as unknown;
    if (!Array.isArray(listed)) {
      log.warn("signin.github_emails_unavailable", {
        provider,
        status: answer.status,
        reason: "malformed",
      });
      return undefined;
    }
    for (const entry of listed as { email?: unknown; primary?: unknown; verified?: unknown }[]) {
      if (
        entry?.primary === true &&
        entry.verified === true &&
        typeof entry.email === "string" &&
        entry.email.length <= EMAIL_MAX &&
        entry.email.includes("@")
      ) {
        return entry.email;
      }
    }
    return undefined;
  } catch (error) {
    log.warn("signin.github_emails_unavailable", {
      provider,
      reason:
        (error as Error).name === "TimeoutError"
          ? "timeout"
          : error instanceof SyntaxError
            ? "malformed"
            : "unreachable",
    });
    return undefined;
  }
}

/** The GitHub adapter: an OAuth app's web flow with PKCE (VERIFIED_FACTS, WP-30, MT-05). */
function githubProvider(
  config: IdentityProviderConfig,
  env: Environment,
  log: Log,
): BuiltInProvider {
  if (config.clientId === undefined) {
    throw invalid(`The identity provider \`${config.id}\` (github) needs \`clientId\`.`);
  }
  const secret = secretOf(config);
  // Tests point the adapter at a fake GitHub on loopback; nothing else may.
  const base = env["MOSTRA_TEST_GITHUB_BASE"];
  const endpoints =
    base !== undefined && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)
      ? {
          authorize: `${base}/login/oauth/authorize`,
          token: `${base}/login/oauth/access_token`,
          user: `${base}/user`,
          emails: `${base}/user/emails`,
        }
      : GITHUB;
  return {
    id: config.id,
    label: config.label ?? "GitHub",
    kind: "github",
    ...verifiesOf(config),
    authorize(state, pkce, context) {
      const url = new URL(endpoints.authorize);
      url.searchParams.set("client_id", config.clientId as string);
      url.searchParams.set("redirect_uri", context.redirectUri);
      url.searchParams.set("state", state);
      url.searchParams.set("scope", GITHUB_SCOPE);
      url.searchParams.set("allow_signup", "true");
      url.searchParams.set("code_challenge", pkce.challenge);
      url.searchParams.set("code_challenge_method", "S256");
      return url.href;
    },
    async callback(params, context) {
      const deadline = Date.now() + GITHUB_CALLBACK_BUDGET_MS;
      if (params["error"] !== undefined) {
        throw new Error(`GitHub refused the sign-in (${params["error"]}).`);
      }
      const code = params["code"];
      if (code === undefined) throw new Error("GitHub sent no code.");
      const exchanged = await timedFetch(endpoints.token, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          client_id: config.clientId as string,
          client_secret: secret,
          code,
          redirect_uri: context.redirectUri,
          code_verifier: context.pkce.verifier,
        }).toString(),
      });
      const token = (await exchanged.json().catch(() => ({}))) as {
        access_token?: string;
        scope?: string;
        error?: string;
      };
      if (!exchanged.ok || typeof token.access_token !== "string") {
        throw new Error(`GitHub's code exchange failed (${token.error ?? exchanged.status}).`);
      }
      const headers = {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token.access_token}`,
        "user-agent": "mostra-remote-server",
        "x-github-api-version": GITHUB_API_VERSION,
      };
      // The address beside the account, in parallel, so it adds no wait of its own.
      const primary = grantsAddresses(token.scope)
        ? verifiedPrimary(endpoints.emails, headers, config.id, log, deadline)
        : Promise.resolve(undefined);
      const user = await timedFetch(endpoints.user, { headers });
      const found = (await user.json().catch(() => ({}))) as {
        id?: number;
        login?: string;
        name?: string | null;
        email?: string | null;
        created_at?: string;
        public_repos?: number;
        public_gists?: number;
        followers?: number;
      };
      if (!user.ok || typeof found.id !== "number") {
        throw new Error(`GitHub's user lookup failed (${user.status}).`);
      }
      // The primary address GitHub verified, vouched for as such; without one, the public address
      // `GET /user` gives (only when the person made one public), unflagged as before (MT-05).
      const verified = await primary;
      return {
        provider: config.id,
        // The numeric ID: a login can be renamed and then taken by someone else.
        subject: String(found.id),
        ...(verified !== undefined
          ? { email: verified, emailVerified: true }
          : typeof found.email === "string"
            ? { email: found.email }
            : {}),
        name: found.name ?? found.login ?? String(found.id),
        // The login is what GitHub verifies as the person's own: the sender line names it beside
        // "GitHub", never the display name anyone may choose (MT-08). Recorded at each sign-in.
        ...(typeof found.login === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(found.login)
          ? { handle: found.login }
          : {}),
        // What the same answer tells an operator's policy (an account's age and its public
        // counts, so a fresh, empty account is told from an established one with no other
        // request inside `accounts.resolve`'s time limit, MT-03); a count GitHub didn't give is
        // left out rather than guessed.
        facts: {
          login: found.login ?? null,
          ...(found.created_at !== undefined ? { createdAt: found.created_at } : {}),
          ...count("publicRepos", found.public_repos),
          ...count("publicGists", found.public_gists),
          ...count("followers", found.followers),
        },
      };
    },
  };
}

/**
 * The development adapter: the device page and the sign-in page ask for a name and trust it
 * (D166 item 4). Its `authorize` sends the person to the server's own name page.
 */
function developmentProvider(config: IdentityProviderConfig, apiOrigin: string): BuiltInProvider {
  return {
    id: config.id,
    label: config.label ?? "Development sign-in",
    kind: "development",
    authorize(state) {
      const url = new URL(`${apiOrigin}/signin/${config.id}/name`);
      url.searchParams.set("state", state);
      return url.href;
    },
    async callback(params) {
      const name = (params["name"] ?? "").trim().slice(0, 64);
      if (name === "") throw new Error("No name was given.");
      return { provider: config.id, subject: name.toLowerCase(), name };
    },
  };
}

/** Builds the configured providers; a provider it can't use stops the server, naming it. */
export function builtInProviders(
  configs: readonly IdentityProviderConfig[],
  options: { readonly apiOrigin: string; readonly env: Environment; readonly log: Log },
): BuiltInProvider[] {
  const seen = new Set<string>();
  return configs.map((config) => {
    if (seen.has(config.id)) throw invalid(`Two identity providers are named \`${config.id}\`.`);
    seen.add(config.id);
    const provider =
      config.kind === "oidc"
        ? oidcProvider(config, options.env)
        : config.kind === "github"
          ? githubProvider(config, options.env, options.log)
          : developmentProvider(config, options.apiOrigin);
    options.log.info("signin.provider", { id: config.id, kind: config.kind });
    return config.button === undefined ? provider : { ...provider, button: config.button };
  });
}
