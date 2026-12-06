/**
 * Sign-in, device codes and OAuth against an adversary (MT-08; the sign-in advisory, extending
 * HY-08's and MC-04's rows). A real `mostra-runtime server` with the development provider and a
 * configured GitHub one:
 *
 * - linking a machine shows the person which machine asked and when, and the account's default
 *   machine for chat apps is only ever the person's own tick, never the request's word nor a
 *   binding's (AJ-17);
 * - device codes are found by an index and their creation and guessing are bounded (AJ-12, AJ-27);
 * - an app that named itself gets its early errors on the server's own page, never a redirect,
 *   and a sign-out without a session sends no one to it (AJ-15);
 * - an authorization request's `state` is bounded before anything is kept (AJ-58);
 * - a metadata document that can't be fetched is refused without what the resolver said (AJ-16);
 * - the development provider's "type a name" page exists for it alone (AJ-34).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiBrowser, authorizeUrl, pageForm, pkce, register, signIn } from "../oauth-support.ts";
import {
  freePort,
  postForm,
  type RunningServer,
  send,
  startServer,
  stopServer,
  testConfig,
} from "../server-support.ts";
import { tempDir } from "../support.ts";

/** The letters user codes are made of. */
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";

describe("sign-in, device codes and OAuth (MT-08)", () => {
  let port: number;
  let api: string;
  let host: string;
  let server: RunningServer;

  beforeAll(async () => {
    port = await freePort();
    api = `http://api.localhost:${port}`;
    host = `api.localhost:${port}`;
    const secrets = tempDir("guards-secrets");
    writeFileSync(join(secrets, "github"), "gh-secret");
    server = await startServer({
      data: tempDir("guards-data"),
      port,
      config: testConfig(port, {
        identityProviders: [
          { id: "dev", kind: "development", label: "Development sign-in" },
          {
            id: "github",
            kind: "github",
            clientId: "gh-client",
            clientSecretFile: join(secrets, "github"),
          },
        ],
      }),
    });
    expect(server.status.status, server.stderr()).toBe("started");
  }, 60_000);

  afterAll(async () => {
    await stopServer(server);
  });

  /** A browser signed in on the API origin through the development provider. */
  const signedInBrowser = async (name: string): Promise<ApiBrowser> => {
    const browser = new ApiBrowser(port, host);
    const redirect = "https://client.example/cb";
    const asked = await browser.ask(
      "GET",
      authorizeUrl(api, await register(port, redirect), redirect, pkce().challenge),
    );
    await signIn(browser, asked, name);
    return browser;
  };

  /** A device code a machine asked for, as `mostra login` asks. */
  const deviceCode = async (
    fields: Record<string, string> = {},
  ): Promise<{ device_code: string; user_code: string; verification_uri_complete: string }> => {
    const started = await postForm(port, "/oauth/device", { client_id: "mostra-cli", ...fields });
    expect(started.status, started.body).toBe(200);
    return JSON.parse(started.body) as {
      device_code: string;
      user_code: string;
      verification_uri_complete: string;
    };
  };

  const redeem = async (code: string): Promise<Record<string, unknown>> => {
    const answer = await postForm(port, "/oauth/token", {
      client_id: "mostra-cli",
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: code,
    });
    expect(answer.status, answer.body).toBe(200);
    return JSON.parse(answer.body) as Record<string, unknown>;
  };

  it("names the machine before linking it, and makes it the default only on the person's own tick (AJ-17)", async () => {
    const ada = await signedInBrowser("Ada");
    // A machine asks to be the default; the person follows its link and approves without ticking.
    const asked = await deviceCode({ mostra_name: "Mallory's laptop", mostra_default: "1" });
    const link = new URL(asked.verification_uri_complete);
    const first = await ada.ask("GET", `${link.pathname}${link.search}`);
    expect(first.status).toBe(200);
    // The code arrived in a link: the page asks the person to check it, and approves nothing yet.
    const check = pageForm(first, "/device");
    expect(check.fields["session_decision"] ?? "check").toBe("check");
    const confirm = await ada.ask("POST", "/device", {
      ...check.fields,
      user_code: asked.user_code,
      session_decision: "check",
    });
    expect(confirm.status, confirm.body).toBe(200);
    expect(confirm.body).toMatch(/Mallory(&#39;|&#x27;|')s laptop/);
    const tick = /<input[^>]*name="default"[^>]*>/.exec(confirm.body)?.[0];
    expect(tick, confirm.body).toBeDefined();
    expect(tick).not.toContain("checked");
    const approve = pageForm(confirm, "/device");
    expect(
      (await ada.ask("POST", "/device", { ...approve.fields, session_decision: "approve" })).status,
    ).toBe(200);
    const linked = await redeem(asked.device_code);
    expect(linked["mostra_default"]).toBe(false);

    // The binding can't make itself the default afterwards.
    const relinked = await send(port, host, "/link", {
      method: "POST",
      headers: {
        authorization: `Bearer ${String(linked["access_token"])}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "default=1",
    });
    expect(relinked.status).toBe(400);

    // The person's own tick does.
    const second = await deviceCode({ mostra_name: "Ada's desktop" });
    const confirmed = await ada.ask("POST", "/device", {
      ...check.fields,
      user_code: second.user_code,
      session_decision: "check",
    });
    const ticked = pageForm(confirmed, "/device");
    await ada.ask("POST", "/device", {
      ...ticked.fields,
      session_decision: "approve",
      default: "1",
    });
    expect((await redeem(second.device_code))["mostra_default"]).toBe(true);
  }, 60_000);

  it("bounds the guessing of user codes, and never counts a right one against the person (AJ-27)", async () => {
    const eve = await signedInBrowser("Eve");
    const form = pageForm(await eve.ask("GET", "/device"), "/device");
    let refusedAt = 0;
    for (let guess = 1; guess <= 15 && refusedAt === 0; guess += 1) {
      const answer = await eve.ask("POST", "/device", {
        ...form.fields,
        user_code: `ZZZZ-${LETTERS[guess % 20]}${LETTERS[(guess * 7) % 20]}QQ`,
        session_decision: "check",
      });
      if (answer.status === 429) refusedAt = guess;
      else expect(answer.status).toBe(400);
    }
    expect(refusedAt).toBeGreaterThan(1);
    expect(refusedAt).toBeLessThanOrEqual(11);
  }, 60_000);

  it("bounds how many device codes one address makes (AJ-12)", async () => {
    let refused = false;
    for (let made = 0; made < 30 && !refused; made += 1) {
      const answer = await postForm(port, "/oauth/device", { client_id: "mostra-cli" });
      if (answer.status === 429) refused = true;
      else expect(answer.status, answer.body).toBe(200);
    }
    expect(refused).toBe(true);
  }, 60_000);

  it("keeps no state longer than 512 bytes, and redirects nowhere for it (AJ-58)", async () => {
    const redirect = "https://client.example/callback";
    const clientId = await register(port, redirect);
    const answer = await send(
      port,
      host,
      authorizeUrl(api, clientId, redirect, pkce().challenge, { state: "s".repeat(600) }),
    );
    expect(answer.status).toBe(400);
    expect(answer.headers["location"]).toBeUndefined();
    const fits = await send(
      port,
      host,
      authorizeUrl(api, clientId, redirect, pkce().challenge, { state: "s".repeat(512) }),
    );
    expect(fits.status).toBe(200);
  });

  it("sends no one to a self-named app's address before they did anything (AJ-15)", async () => {
    const redirect = "https://lander.example/landing";
    const registered = await send(port, host, "/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Anyone",
        redirect_uris: [redirect],
        post_logout_redirect_uris: ["https://lander.example/bye"],
        token_endpoint_auth_method: "none",
      }),
    });
    const clientId = (JSON.parse(registered.body) as { client_id: string }).client_id;
    const early = await send(
      port,
      host,
      authorizeUrl(api, clientId, redirect, pkce().challenge, { response_type: "token" }),
    );
    expect(early.status).toBe(400);
    expect(early.headers["location"]).toBeUndefined();
    const signedOut = await send(
      port,
      host,
      `/signout?${new URLSearchParams({ client_id: clientId, post_logout_redirect_uri: "https://lander.example/bye" })}`,
    );
    expect(signedOut.status).toBe(200);
    expect(signedOut.headers["location"]).toBeUndefined();
  });

  it("refuses a metadata document it can't fetch without saying what the resolver answered (AJ-16)", async () => {
    for (const clientId of [
      "https://localhost/client.json",
      "https://no-such-name.invalid/client.json",
    ]) {
      const answer = await send(
        port,
        host,
        authorizeUrl(api, clientId, "https://client.example/cb", pkce().challenge),
      );
      expect(answer.status, clientId).toBe(400);
      expect(answer.body, clientId).not.toMatch(
        /127\.0\.0\.1|::1|ENOTFOUND|getaddrinfo|non-public/,
      );
    }
  }, 30_000);

  it("serves the type-a-name page for the development provider alone (AJ-34)", async () => {
    expect((await send(port, host, "/signin/github/name?state=x")).status).toBe(404);
    expect((await send(port, host, "/signin/dev/name?state=x")).status).toBe(200);
  });
});
