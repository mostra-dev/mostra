/**
 * The authorization server for MCP clients (MC-04; INTERFACES §18.5; the MCP authorization
 * specification of 2026-07-28, VERIFIED_FACTS): metadata, Dynamic Client Registration, Client ID
 * Metadata Documents (fetched only from a public address, with no redirect), the authorization
 * code flow with PKCE S256 through a provider sign-in and the server's own consent, `iss` in every
 * answer, resource indicators with an audience check, and rotating refresh tokens whose reuse
 * revokes the grant. A metadata-document client the operator vouches for (`operatorClients`,
 * MT-05) is named on the consent page as the server's own, and still asked once per account. A
 * real `mostra-runtime server` with the development provider; a browser is played with plain
 * requests and a cookie jar for the API origin.
 */
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiBrowser, located, pageForm, pkce } from "../oauth-support.ts";
import {
  freePort,
  type Reply,
  type RunningServer,
  send,
  startServer,
  stopServer,
  testConfig,
} from "../server-support.ts";
import { tempDir } from "../support.ts";

describe("the authorization server for MCP clients (MC-04)", () => {
  let port: number;
  let server: RunningServer;
  let api: string;
  let documents: Server;
  let documentsOrigin: string;
  /** What the document server answers, by path; every path it was asked, in order. */
  const served = new Map<string, { status: number; body?: unknown; location?: string }>();
  const asked: string[] = [];

  beforeAll(async () => {
    documents = createServer((request, response) => {
      asked.push(request.url ?? "");
      const answer = served.get(request.url ?? "") ?? { status: 404 };
      response.writeHead(answer.status, {
        "content-type": "application/json",
        ...(answer.location ? { location: answer.location } : {}),
      });
      response.end(answer.body === undefined ? "" : JSON.stringify(answer.body));
    });
    await new Promise<void>((resolve) => documents.listen(0, "127.0.0.1", resolve));
    // A name, never a literal address, so the fetch resolves it through the server's own lookup.
    documentsOrigin = `http://localhost:${(documents.address() as AddressInfo).port}`;
    port = await freePort();
    api = `http://api.localhost:${port}`;
    server = await startServer({
      data: tempDir("oauth-data"),
      port,
      config: testConfig(port, {
        operatorClients: [
          {
            clientId: `${documentsOrigin.replace("http:", "https:")}/account.json`,
            name: "Example Cloud account",
          },
        ],
      }),
      env: { MOSTRA_TEST_CIMD_ORIGIN: documentsOrigin, MOSTRA_TEST_ROTATION_GRACE_MS: "1500" },
    });
    expect(server.status.status, server.stderr()).toBe("started");
  }, 60_000);

  afterAll(async () => {
    await stopServer(server);
    documents.close();
  });

  const browser = () => new ApiBrowser(port, `api.localhost:${port}`);

  /** Signs a browser in through the development provider, from wherever a page sent it. */
  const signIn = async (who: ApiBrowser, signInPage: Reply, name: string): Promise<URL> => {
    const start = /href="(\/signin\/dev\/start\?next=[^"]+)"/.exec(signInPage.body);
    expect(start, signInPage.body).not.toBeNull();
    const toName = located(
      await who.ask("GET", (start as RegExpExecArray)[1]!.replace(/&amp;/g, "&")),
    );
    const state = toName.searchParams.get("state") as string;
    const done = await who.ask("POST", "/signin/dev/name", { state, name });
    return located(done);
  };

  /** Registers a public client by Dynamic Client Registration. */
  const register = async (redirect: string, name = "Test client"): Promise<string> => {
    const reply = await send(port, `api.localhost:${port}`, "/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: name,
        redirect_uris: [redirect],
        token_endpoint_auth_method: "none",
      }),
    });
    expect(reply.status, reply.body).toBe(201);
    return (JSON.parse(reply.body) as { client_id: string }).client_id;
  };

  const authorizeUrl = (
    clientId: string,
    redirect: string,
    challenge: string,
    extra: Record<string, string> = {},
  ) =>
    `/oauth/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirect,
      state: "st-1",
      code_challenge: challenge,
      code_challenge_method: "S256",
      resource: `${api}/mcp`,
      scope: "mostra offline_access",
      ...extra,
    })}`;

  /** Approves on the consent page a reply shows; answers the redirect to the client. */
  const approve = async (who: ApiBrowser, consent: Reply): Promise<URL> => {
    expect(consent.status, consent.body).toBe(200);
    const { action, fields } = pageForm(consent, "/oauth/authorize/continue");
    return located(await who.ask("POST", action, { ...fields, decision: "approve" }));
  };

  const token = (fields: Record<string, string>) =>
    send(port, `api.localhost:${port}`, "/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString(),
    });

  it("advertises what Claude's client needs: CIMD with none, DCR, S256, iss, offline_access", async () => {
    const metadata = JSON.parse(
      (await send(port, `api.localhost:${port}`, "/.well-known/oauth-authorization-server")).body,
    ) as Record<string, unknown>;
    expect(metadata).toMatchObject({
      issuer: api,
      authorization_endpoint: `${api}/oauth/authorize`,
      token_endpoint: `${api}/oauth/token`,
      registration_endpoint: `${api}/oauth/register`,
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
      code_challenge_methods_supported: ["S256"],
    });
    expect(metadata["token_endpoint_auth_methods_supported"]).toContain("none");
    expect(metadata["scopes_supported"]).toEqual(["mostra", "offline_access"]);
    const resource = JSON.parse(
      (await send(port, `api.localhost:${port}`, "/.well-known/oauth-protected-resource/mcp")).body,
    ) as Record<string, unknown>;
    expect(resource).toMatchObject({ resource: `${api}/mcp`, authorization_servers: [api] });
    // The resource lists `mostra` only: refresh tokens are no resource's requirement.
    expect(resource["scopes_supported"]).toEqual(["mostra"]);
  });

  it("signs in, asks its own consent, issues a code with iss, and exchanges it under PKCE for its audience", async () => {
    const redirect = "https://client.example/callback";
    const clientId = await register(redirect);
    const who = browser();
    const { verifier, challenge } = pkce();
    const first = await who.ask("GET", authorizeUrl(clientId, redirect, challenge));
    expect(first.status).toBe(200);
    expect(first.body).toContain("Sign in to Mostra");
    const back = await signIn(who, first, "Ada");
    const consent = await who.ask("GET", `${back.pathname}${back.search}`);
    expect(consent.body).toContain("Test client");
    expect(consent.body).toContain("An app calling itself <strong>");
    expect(consent.body).toContain("client.example");
    const answer = await approve(who, consent);
    expect(answer.origin + answer.pathname).toBe(redirect);
    expect(answer.searchParams.get("state")).toBe("st-1");
    expect(answer.searchParams.get("iss")).toBe(api);
    const code = answer.searchParams.get("code") as string;

    // A wrong verifier gets nothing, and the code is spent at its first presentation.
    const wrong = await token({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: redirect,
      code_verifier: randomBytes(32).toString("base64url"),
    });
    expect(wrong.status).toBe(400);
    expect(JSON.parse(wrong.body).error).toBe("invalid_grant");
    const reused = await token({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: redirect,
      code_verifier: verifier,
    });
    expect(JSON.parse(reused.body).error).toBe("invalid_grant");

    // A fresh code, the right verifier: tokens for the MCP endpoint, and only for it.
    const again = await who.ask("GET", authorizeUrl(clientId, redirect, challenge));
    const code2 = located(again).searchParams.get("code") as string;
    const tokens = await token({
      grant_type: "authorization_code",
      client_id: clientId,
      code: code2,
      redirect_uri: redirect,
      code_verifier: verifier,
      resource: `${api}/mcp`,
    });
    expect(tokens.status, tokens.body).toBe(200);
    const issued = JSON.parse(tokens.body) as {
      access_token: string;
      refresh_token: string;
      scope: string;
    };
    expect(issued.scope).toBe("mostra offline_access");
    // The audience check: a token for /mcp opens no binding and uploads no file.
    const upload = await send(port, `api.localhost:${port}`, `/files/${"0".repeat(64)}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${issued.access_token}` },
      body: "x",
    });
    expect(upload.status).toBe(401);

    // Rotation: two refreshes inside the grace get one successor; a use after it revokes all.
    const refresh = () =>
      token({
        grant_type: "refresh_token",
        client_id: clientId,
        refresh_token: issued.refresh_token,
      });
    const [one, two] = await Promise.all([refresh(), refresh()]);
    expect(one.status, one.body).toBe(200);
    expect(two.status, two.body).toBe(200);
    const successor = JSON.parse(one.body).refresh_token as string;
    expect(JSON.parse(two.body).refresh_token).toBe(successor);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    const late = await refresh();
    expect(JSON.parse(late.body).error).toBe("invalid_grant");
    const after = await token({
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: successor,
    });
    expect(JSON.parse(after.body).error).toBe("invalid_grant");

    // A code presented a second time revokes the grant its first presentation made (OAuth 2.1
    // §4.1.3): its access token opens nothing, its refresh token refreshes nothing.
    const third = await who.ask("GET", authorizeUrl(clientId, redirect, challenge));
    const code3 = located(third).searchParams.get("code") as string;
    const exchange = {
      grant_type: "authorization_code",
      client_id: clientId,
      code: code3,
      redirect_uri: redirect,
      code_verifier: verifier,
      resource: `${api}/mcp`,
    };
    // A request that leaves out the redirect URI its authorization named is refused, and spends it.
    const { redirect_uri: _named, ...withoutRedirect } = exchange;
    const noRedirect = await token(withoutRedirect);
    expect(JSON.parse(noRedirect.body).error).toBe("invalid_grant");
    const fourth = await who.ask("GET", authorizeUrl(clientId, redirect, challenge));
    const code4 = located(fourth).searchParams.get("code") as string;
    const exchanged = await token({ ...exchange, code: code4 });
    expect(exchanged.status, exchanged.body).toBe(200);
    const stolen = JSON.parse(exchanged.body) as { access_token: string; refresh_token: string };
    const mcp = (bearer: string) =>
      send(port, `api.localhost:${port}`, "/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${bearer}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
    expect((await mcp(stolen.access_token)).status).not.toBe(401);
    const replayed = await token({ ...exchange, code: code4 });
    expect(JSON.parse(replayed.body).error).toBe("invalid_grant");
    expect((await mcp(stolen.access_token)).status).toBe(401);
    const refreshed = await token({
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: stolen.refresh_token,
    });
    expect(JSON.parse(refreshed.body).error).toBe("invalid_grant");

    // A refresh token sent as a code is no code: refused, and the token is left as it was, so its
    // holder's next refresh works (Fable review, 9).
    const fifth = await who.ask("GET", authorizeUrl(clientId, redirect, challenge));
    const kept = JSON.parse(
      (await token({ ...exchange, code: located(fifth).searchParams.get("code") as string })).body,
    ) as { refresh_token: string };
    const misused = await token({ ...exchange, code: kept.refresh_token });
    expect(JSON.parse(misused.body).error).toBe("invalid_grant");
    const stillGood = await token({
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: kept.refresh_token,
    });
    expect(stillGood.status, stillGood.body).toBe(200);
    // Another client can't use this client's refresh token either.
  }, 60_000);

  it("asks consent again for another client: an approval never carries over", async () => {
    const who = browser();
    const { challenge } = pkce();
    const firstClient = await register("https://one.example/cb", "One");
    const first = await who.ask(
      "GET",
      authorizeUrl(firstClient, "https://one.example/cb", challenge),
    );
    const back = await signIn(who, first, "Grace");
    await approve(who, await who.ask("GET", `${back.pathname}${back.search}`));
    // Signed in and approved for One; Two still gets the consent page, never a code.
    const secondClient = await register("https://two.example/cb", "Two");
    const second = await who.ask(
      "GET",
      authorizeUrl(secondClient, "https://two.example/cb", challenge),
    );
    expect(second.status).toBe(200);
    expect(second.body).toContain("Two");
    expect(second.headers["location"]).toBeUndefined();
  }, 60_000);

  it("matches loopback redirects without their port only for 127.0.0.1, [::1] and localhost", async () => {
    const { challenge } = pkce();
    const loopback = await register("http://127.0.0.1/callback");
    const ok = await send(
      port,
      `api.localhost:${port}`,
      authorizeUrl(loopback, "http://127.0.0.1:49321/callback", challenge),
    );
    expect(ok.status).toBe(200);
    const local = await register("http://localhost/callback");
    expect(
      (
        await send(
          port,
          `api.localhost:${port}`,
          authorizeUrl(local, "http://localhost:3118/callback", challenge),
        )
      ).status,
    ).toBe(200);
    const v6 = await register("http://[::1]/callback");
    expect(
      (
        await send(
          port,
          `api.localhost:${port}`,
          authorizeUrl(v6, "http://[::1]:7000/callback", challenge),
        )
      ).status,
    ).toBe(200);
    // Any other host matches exactly: another port, path or host is refused before any redirect.
    const exact = await register("https://app.example:8443/callback");
    const moved = await send(
      port,
      `api.localhost:${port}`,
      authorizeUrl(exact, "https://app.example:9443/callback", challenge),
    );
    expect(moved.status).toBe(400);
    expect(moved.headers["location"]).toBeUndefined();
    const otherPath = await send(
      port,
      `api.localhost:${port}`,
      authorizeUrl(loopback, "http://127.0.0.1:49321/elsewhere", challenge),
    );
    expect(otherPath.status).toBe(400);
  });

  it("answers errors to the client with iss, and refuses plain PKCE and a foreign resource", async () => {
    const redirect = "https://errors.example/cb";
    const clientId = await register(redirect);
    // Before anyone has signed in or decided, a client that only names itself is shown the error
    // on this server's own page, never sent back to its address (MT-08, AJ-15; RFC 9700 §4.11.2).
    const plain = await send(
      port,
      `api.localhost:${port}`,
      authorizeUrl(clientId, redirect, "x".repeat(43), { code_challenge_method: "plain" }),
    );
    expect(plain.status).toBe(400);
    expect(plain.headers["location"]).toBeUndefined();
    expect(plain.body).toContain("PKCE with S256 is required.");
    const foreign = await send(
      port,
      `api.localhost:${port}`,
      authorizeUrl(clientId, redirect, pkce().challenge, { resource: "https://other.example/mcp" }),
    );
    expect(foreign.status).toBe(400);
    expect(foreign.headers["location"]).toBeUndefined();
    // Once the person has signed in and refuses, the client hears it, with `iss`.
    const who = browser();
    const first = await who.ask("GET", authorizeUrl(clientId, redirect, pkce().challenge));
    const back = await signIn(who, first, "Ada");
    const consent = await who.ask("GET", `${back.pathname}${back.search}`);
    const { action, fields } = pageForm(consent, "/oauth/authorize/continue");
    const denied = located(await who.ask("POST", action, { ...fields, decision: "deny" }));
    expect(denied.origin + denied.pathname).toBe(redirect);
    expect(denied.searchParams.get("error")).toBe("access_denied");
    expect(denied.searchParams.get("iss")).toBe(api);
  });

  it("uses a Client ID Metadata Document, and never fetches one at a private address or through a redirect", async () => {
    // A document on the test origin (allowed by name for tests, as a public host would be).
    const clientId = `${documentsOrigin.replace("http:", "https:")}/client.json`;
    served.set("/client.json", {
      status: 200,
      body: {
        client_id: clientId,
        client_name: "Claude (test)",
        redirect_uris: ["https://claude.example/cb"],
      },
    });
    const { challenge } = pkce();
    const page = await send(
      port,
      `api.localhost:${port}`,
      authorizeUrl(clientId, "https://claude.example/cb", challenge),
    );
    expect(page.status, page.body).toBe(200);
    expect(asked).toContain("/client.json");

    // Behind a redirect: refused, the redirect never followed.
    served.set("/moved.json", { status: 302, location: "/client.json" });
    const before = asked.length;
    const moved = await send(
      port,
      `api.localhost:${port}`,
      authorizeUrl(
        `${documentsOrigin.replace("http:", "https:")}/moved.json`,
        "https://claude.example/cb",
        challenge,
      ),
    );
    expect(moved.status).toBe(400);
    expect(asked.slice(before)).toEqual(["/moved.json"]);

    // At a loopback or private address (no test exception for it): never fetched at all, by
    // address or by a name that resolves to one.
    const count = asked.length;
    // IPv6 forms that reach an IPv4 address too: mapped (which a URL writes as `::ffff:7f00:1`),
    // compatible, NAT64 and 6to4.
    for (const address of [
      "127.0.0.2",
      "10.0.0.1",
      "169.254.169.254",
      "[::1]",
      "[::ffff:127.0.0.1]",
      "[::ffff:a9fe:a9fe]",
      "[::127.0.0.1]",
      "[64:ff9b::a00:1]",
      "[2002:7f00:1::1]",
    ]) {
      const refused = await send(
        port,
        `api.localhost:${port}`,
        authorizeUrl(`https://${address}/client.json`, "https://claude.example/cb", challenge),
      );
      // Refused with one plain message: what the name resolved to stays in the server's log
      // (MT-08, AJ-16).
      expect(refused.status, address).toBe(400);
      expect(refused.body, address).not.toMatch(/address isn|ENOTFOUND|getaddrinfo/);
    }
    const named = await send(
      port,
      `api.localhost:${port}`,
      authorizeUrl(
        // A name that resolves to loopback, at an origin other than the test's own: the lookup
        // refuses it before anything connects.
        `https://localhost:${Number(new URL(documentsOrigin).port) + 1}/client.json`,
        "https://claude.example/cb",
        challenge,
      ),
    );
    expect(named.status).toBe(400);
    // Nothing of what the name resolved to reaches the requester (MT-08, AJ-16).
    expect(named.body).not.toMatch(/non-public address|127\.0\.0\.1|::1/);
    expect(asked.length).toBe(count);
  }, 60_000);

  it("names an operator's own client as the server's own, and still asks its consent once per account", async () => {
    const own = `${documentsOrigin.replace("http:", "https:")}/account.json`;
    const other = `${documentsOrigin.replace("http:", "https:")}/stranger.json`;
    served.set("/account.json", {
      status: 200,
      body: {
        client_id: own,
        // The name a document gives itself is never the one shown for a vouched client.
        client_name: "Whatever the document says",
        redirect_uris: ["https://account.example/signin/done"],
      },
    });
    served.set("/stranger.json", {
      status: 200,
      body: {
        client_id: other,
        client_name: "Example Cloud account",
        redirect_uris: ["https://stranger.example/cb"],
      },
    });
    const { challenge } = pkce();
    const who = browser();
    const first = await who.ask(
      "GET",
      authorizeUrl(own, "https://account.example/signin/done", challenge),
    );
    const back = await signIn(who, first, "Hedy");
    const consent = await who.ask("GET", `${back.pathname}${back.search}`);
    expect(consent.status, consent.body).toBe(200);
    expect(consent.body).toContain("Allow Example Cloud account?");
    expect(consent.body).toContain(
      '<strong>Example Cloud account</strong> <span class="m-hint">(this server&#39;s own app)</span>',
    );
    expect(consent.body).not.toContain("An app calling itself");
    expect(consent.body).not.toContain("Whatever the document says");
    expect(consent.body).toContain("account.example");
    // Approved once, the next sign-in of this account goes straight back with a code.
    const answer = await approve(who, consent);
    expect(answer.origin + answer.pathname).toBe("https://account.example/signin/done");
    expect(answer.searchParams.get("code")).toBeTruthy();
    const again = await who.ask(
      "GET",
      authorizeUrl(own, "https://account.example/signin/done", challenge),
    );
    expect(again.status).toBe(303);
    expect(located(again).searchParams.get("code")).toBeTruthy();

    // Another account is asked for itself: the operator's word names the client, never consents.
    const second = browser();
    const theirs = await second.ask(
      "GET",
      authorizeUrl(own, "https://account.example/signin/done", challenge),
    );
    const theirBack = await signIn(second, theirs, "Grace");
    const theirConsent = await second.ask("GET", `${theirBack.pathname}${theirBack.search}`);
    expect(theirConsent.status).toBe(200);
    expect(theirConsent.body).toContain("this server&#39;s own app");

    // A client that sends the same ID written otherwise (an upper-case host) is the same document,
    // matched once normalized: named as the operator names it.
    const shouting = own.replace("localhost", "LOCALHOST");
    const third = browser();
    const shouted = await third.ask(
      "GET",
      authorizeUrl(shouting, "https://account.example/signin/done", challenge),
    );
    const shoutedBack = await signIn(third, shouted, "Ada");
    const shoutedConsent = await third.ask("GET", `${shoutedBack.pathname}${shoutedBack.search}`);
    expect(shoutedConsent.status, shoutedConsent.body).toBe(200);
    expect(shoutedConsent.body).toContain("this server&#39;s own app");

    // Any other metadata-document client is as before, even one naming itself as the operator's.
    const stranger = await who.ask(
      "GET",
      authorizeUrl(other, "https://stranger.example/cb", challenge),
    );
    expect(stranger.status, stranger.body).toBe(200);
    expect(stranger.body).toContain("An app calling itself <strong>Example Cloud account</strong>");
    expect(stranger.body).not.toContain("this server&#39;s own app");
  }, 60_000);

  // Last: it spends this address's registrations for the minute.
  it("lets an address register a few clients a minute, and says when to try again", async () => {
    const answers: { status: number; retryAfter: string | undefined }[] = [];
    for (let index = 0; index < 12; index++) {
      const reply = await send(port, `api.localhost:${port}`, "/oauth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: `Flood ${index}`,
          redirect_uris: ["https://flood.example/cb"],
          token_endpoint_auth_method: "none",
        }),
      });
      const after = reply.headers["retry-after"];
      answers.push({
        status: reply.status,
        retryAfter: typeof after === "string" ? after : undefined,
      });
    }
    const limited = answers.filter((answer) => answer.status === 429);
    expect(limited.length, JSON.stringify(answers)).toBeGreaterThan(0);
    expect(answers.filter((answer) => answer.status === 201).length).toBeLessThanOrEqual(10);
    for (const answer of limited) expect(Number(answer.retryAfter)).toBeGreaterThanOrEqual(1);
  });
});
