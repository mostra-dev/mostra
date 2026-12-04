/**
 * The server's own doors (MT-08): the owner's binding, version files and their listings, what the
 * API origin and a label serve, the authorization server, signing out, cookies, and what a
 * malformed request is told. Real `mostra-runtime server` processes, signed in to as `mostra
 * login` and a chat app would.
 */
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  type HostedPushResult,
  hostedPushMethod,
  type ListingEntry,
  type VersionPush,
  viewUrlMethod,
} from "@mostra/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { ownerInitialize, startBinding } from "../../packages/runtime/src/link/index.ts";
import { silentLog } from "../../packages/runtime/src/log.ts";
import { listingDigest, versionIdFor } from "../../packages/runtime/src/publish/index.ts";
import { Browser, openLink, raw } from "../../packages/runtime/test/browser-client.ts";
import {
  ApiBrowser,
  approve,
  authorizeUrl,
  located,
  mcpAccessToken,
  pkce,
  register,
  signIn,
  token,
} from "../../packages/runtime/test/oauth-support.ts";
import { control } from "../../packages/runtime/test/operator-support.ts";
import {
  deviceSignIn,
  freePort,
  postForm,
  type RunningServer,
  type SignedIn,
  send,
  startServer,
  stopServer,
  testConfig,
} from "../../packages/runtime/test/server-support.ts";
import { tempDir } from "../../packages/runtime/test/support.ts";

// A file path, not a URL's path: on Windows `URL.pathname` reads `/D:/…`.
const OPERATOR = fileURLToPath(
  new URL("../../packages/runtime/test/fixtures/operator.mjs", import.meta.url),
);

const sha = (bytes: string | Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** An artifact ID made of `word` (Crockford's letters only), padded with zeros. */
const idOf = (word: string): string => `art_01M8PQ${word}`.padEnd(30, "0");

/** A version as an owner pushes it: two client files, a server bundle and its registry. */
function version(artifactId: string, marker: string, paths?: readonly string[]) {
  const files = new Map<string, string>([
    ["client/index.html", `<!doctype html><title>${marker}</title><p>${marker}</p>`],
    ["client/assets/app.js", `console.log(${JSON.stringify(marker)});`],
    ["server/entry.mjs", `export const functions = {}; // ${marker}`],
    ["registry.json", JSON.stringify({ schemaVersion: 1, entry: "index.tsx", actions: [] })],
  ]);
  const listing: ListingEntry[] = [...files].map(([path, text], index) => [
    paths?.[index] ?? path,
    false,
    sha(text),
    Buffer.byteLength(text),
  ]);
  const sourceDigest = sha(`source ${marker}`);
  const envDigest = sha("env");
  const versionId = versionIdFor(artifactId, sourceDigest, envDigest);
  const outputDigest = listingDigest(
    listing.map(([path, executable, hash]) => ({ path, executable, sha256: hash })),
  );
  const push: VersionPush = {
    versionId,
    number: 1,
    sourceDigest,
    envDigest,
    outputDigest,
    manifest: JSON.stringify({
      schemaVersion: 1,
      artifactId,
      versionId,
      number: 1,
      sourceDigest,
      envDigest,
      outputDigest,
      manifest: { title: marker },
    }),
    registry: files.get("registry.json") as string,
    lock: "lockfileVersion: 1\n",
    listing,
  };
  return { files, push };
}

/** Dials the binding with `bearer`; resolves with the answer to the upgrade, and the socket. */
function dial(port: number, bearer: string): Promise<{ status: number; socket?: WebSocket }> {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/host`, "mostra.host", {
      headers: { host: `api.localhost:${port}`, authorization: `Bearer ${bearer}` },
    });
    socket.on("open", () => resolve({ status: 101, socket }));
    socket.on("unexpected-response", (_request, response) =>
      resolve({ status: response.statusCode ?? 0 }),
    );
    socket.on("error", () => {});
  });
}

/** Whether `text` says anything of the server's insides: a stack, a path or its configuration. */
function revealing(text: string, secrets: readonly string[]): string | undefined {
  if (/\n\s+at [^\n]+\(?[^\n]*:\d+:\d+\)?/.test(text)) return "a stack";
  if (/node:internal|file:\/\/|\/Users\/|\/home\/|\/private\/|[A-Z]:\\\\/.test(text))
    return "a path";
  for (const secret of secrets) if (secret !== "" && text.includes(secret)) return secret;
  return undefined;
}

describe("the server's own doors (MT-08)", () => {
  let port: number;
  let data: string;
  let server: RunningServer;
  let operator: ReturnType<typeof control>;
  let api: string;
  const stops: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    port = await freePort();
    const controlPort = await freePort();
    data = tempDir("security-doors");
    server = await startServer({
      data,
      port,
      config: testConfig(port, { operator: OPERATOR }),
      env: {
        MOSTRA_TEST_OPERATOR_PORT: String(controlPort),
        // A refresh token reused a second after its rotation counts as reused (30 s in use).
        MOSTRA_TEST_ROTATION_GRACE_MS: "1000",
      },
    });
    expect(server.status.status, server.stderr()).toBe("started");
    operator = control(controlPort);
    api = `http://api.localhost:${port}`;
  }, 120_000);

  afterAll(async () => {
    for (const stop of stops.reverse()) await stop();
    await stopServer(server);
  });

  /** A binding session as `who`. */
  const sessionOf = async (who: SignedIn) => {
    const binding = startBinding({
      server: api,
      connectTo: { host: "127.0.0.1", port },
      accessToken: async () => who.accessToken,
      initialize: () =>
        ownerInitialize({
          name: "mostra-security",
          version: "0.0.0",
          instanceId: who.instanceId,
          relayMark: 0,
        }),
      onRequest: () => ({ accepted: true }),
      log: silentLog,
    });
    stops.push(() => binding.stop());
    return binding.ready();
  };

  /** Uploads `bytes` as the file `name` with `who`'s token. */
  const upload = (who: SignedIn, name: string, bytes: string | Buffer) =>
    send(port, `api.localhost:${port}`, `/files/${name}`, {
      method: "PUT",
      headers: {
        authorization: `Bearer ${who.accessToken}`,
        "content-type": "application/octet-stream",
      },
      body: bytes,
    });

  it("refuses the binding to a revoked token, another resource's token and an expired one", async () => {
    const revoked = await deviceSignIn(port, "Ada");
    expect((await dial(port, revoked.accessToken)).status).toBe(101);
    await postForm(port, "/oauth/revoke", { token: revoked.refreshToken, client_id: "mostra-cli" });
    expect((await dial(port, revoked.accessToken)).status).toBe(401);
    // A chat app's token is for `/mcp` alone.
    expect((await dial(port, await mcpAccessToken(port, "Ada"))).status).toBe(401);
    // An expired one, on a server whose tokens live two seconds.
    const shortPort = await freePort();
    const short = await startServer({
      data: tempDir("security-short"),
      port: shortPort,
      env: { MOSTRA_TEST_ACCESS_TTL_MS: "2000" },
    });
    stops.push(() => stopServer(short));
    const brief = await deviceSignIn(shortPort, "Ada");
    expect((await dial(shortPort, brief.accessToken)).status).toBe(101);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect((await dial(shortPort, brief.accessToken)).status).toBe(401);
  }, 120_000);

  it("closes an open binding within a minute of its grant's revocation", async () => {
    const ada = await deviceSignIn(port, "Ada");
    const opened = await dial(port, ada.accessToken);
    expect(opened.status).toBe(101);
    const closed = new Promise<number>((resolve) =>
      opened.socket?.on("close", () => resolve(Date.now())),
    );
    const revokedAt = Date.now();
    await postForm(port, "/oauth/revoke", { token: ada.refreshToken, client_id: "mostra-cli" });
    const at = await Promise.race([
      closed,
      new Promise<number>((resolve) => setTimeout(() => resolve(Number.POSITIVE_INFINITY), 70_000)),
    ]);
    expect(at - revokedAt).toBeLessThanOrEqual(61_000);
  }, 120_000);

  it("refuses an upload with a wrong hash, one no pending push names, and one past the limit", async () => {
    const ada = await deviceSignIn(port, "Ada");
    const session = await sessionOf(ada);
    const artifactId = idOf("SECDATA");
    const { files, push } = version(artifactId, "uploads");
    const pushed = await session.call(hostedPushMethod, { artifactId, version: push });
    expect(pushed.status).toBe("missing");
    const html = files.get("client/index.html") as string;
    // The bytes don't hash to the name.
    expect((await upload(ada, sha(html), `${html}tampered`)).status).toBe(400);
    // A file no pending push of this home names.
    const stray = "a file nobody asked for";
    expect((await upload(ada, sha(stray), stray)).status).toBe(409);
    // More bytes than its push gave it.
    expect((await upload(ada, sha(html), `${html}${" ".repeat(10)}`)).status).toBe(400);
    // Past the operator's storage limit, the push itself is refused.
    await operator.set({ limits: { storage: { code: "FULL", message: "No room." } } });
    try {
      const fuller = version(idOf("SECFVNN"), "past the limit");
      await expect(
        session.call(hostedPushMethod, {
          artifactId: idOf("SECFVNN"),
          version: fuller.push,
        }),
      ).rejects.toMatchObject({ diagnostic: { code: "MOSTRA_REMOTE_LIMIT_REACHED" } });
    } finally {
      await operator.set({ limits: {} });
    }
  }, 120_000);

  it("refuses a listing with a traversing, absolute or look-alike path", async () => {
    const ada = await deviceSignIn(port, "Ada");
    const session = await sessionOf(ada);
    const bad = [
      "client/../server/entry.mjs",
      "/etc/passwd",
      "client/./index.html",
      "client\\index.html",
      "client/C:index.html",
      "client/inde\u0301x.html", // not NFC: a look-alike of another name
      "client//index.html",
      "client/\u0000.html",
    ];
    // The same push with its own paths is taken: each refusal below is for its path alone.
    const good = version(idOf("SECPATHGD"), "path control");
    expect(
      (await session.call(hostedPushMethod, { artifactId: idOf("SECPATHGD"), version: good.push }))
        .status,
    ).toBe("missing");
    for (const [index, path] of bad.entries()) {
      const artifactId = idOf(`SECPATH${String(index)}`);
      const { push } = version(artifactId, `path ${index}`, [path]);
      await expect(
        session.call(hostedPushMethod, { artifactId, version: push }),
        JSON.stringify(path),
      ).rejects.toMatchObject({ diagnostic: { code: "MOSTRA_HOME_INTEGRITY" } });
    }
  }, 120_000);

  it("serves a page's files with nosniff from its label, and none from the API origin", async () => {
    const ada = await deviceSignIn(port, "Ada");
    const session = await sessionOf(ada);
    const artifactId = idOf("SECSERVE");
    const { files, push } = version(artifactId, "served files");
    let answer: HostedPushResult = await session.call(hostedPushMethod, {
      artifactId,
      version: push,
    });
    for (const missing of answer.status === "missing" ? answer.files : []) {
      const text = [...files.values()].find((content) => sha(content) === missing) as string;
      expect((await upload(ada, missing, text)).status).toBe(201);
    }
    answer = await session.call(hostedPushMethod, { artifactId, version: push });
    expect(answer.status).toBe("complete");
    const link = await session.call(viewUrlMethod, { artifact: { artifactId } });
    const browser = new Browser();
    const opened = await openLink(browser, link.url);
    expect(opened.page.status).toBe(200);
    expect(opened.page.header("x-content-type-options")).toBe("nosniff");
    const script = await browser.navigate(`${opened.frameOrigin}/assets/app.js`, opened.link.shell);
    expect(script.header("x-content-type-options")).toBe("nosniff");
    // The API origin serves no page's file, by any path a page's files have.
    const html = sha(files.get("client/index.html") as string);
    for (const path of [
      `/files/${html}`,
      "/index.html",
      "/assets/app.js",
      `/a/${link.url.split("/a/")[1]?.split("#")[0]}`,
    ]) {
      const asked = await send(port, `api.localhost:${port}`, path);
      expect(asked.status, path).not.toBe(200);
      expect(asked.body, path).not.toContain("served files");
    }
  }, 120_000);

  it("holds an authorization to its state, its PKCE verifier, one use of its code and one use of a refresh token", async () => {
    const redirect = "https://client.example/callback";
    const clientId = await register(port, redirect, "Security client");
    const who = new ApiBrowser(port, `api.localhost:${port}`);
    const { verifier, challenge } = pkce();
    const first = await who.ask(
      "GET",
      authorizeUrl(api, clientId, redirect, challenge, { state: "keep-me" }),
    );
    const back = await signIn(who, first, "Ada");
    const answered = await approve(who, await who.ask("GET", `${back.pathname}${back.search}`));
    // The state goes back exactly as it came.
    expect(answered.searchParams.get("state")).toBe("keep-me");
    const code = answered.searchParams.get("code") as string;
    // A wrong verifier gets nothing, and spends the code.
    const wrong = await token(port, {
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: redirect,
      code_verifier: pkce().verifier,
    });
    expect(wrong.status).toBe(400);
    expect(JSON.parse(wrong.body).error).toBe("invalid_grant");
    const late = await token(port, {
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: redirect,
      code_verifier: verifier,
    });
    expect(late.status).toBe(400);
    // A fresh code, redeemed once, then presented again: the grant it made is revoked.
    const again = await approve(
      who,
      await who.ask(
        "GET",
        authorizeUrl(api, clientId, redirect, challenge, { state: "two", prompt: "consent" }),
      ),
    );
    const fields = {
      grant_type: "authorization_code",
      client_id: clientId,
      code: again.searchParams.get("code") as string,
      redirect_uri: redirect,
      code_verifier: verifier,
    };
    const issued = JSON.parse((await token(port, fields)).body) as { refresh_token: string };
    expect(issued.refresh_token).toBeTruthy();
    expect((await token(port, fields)).status).toBe(400);
    const afterReuse = await token(port, {
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: issued.refresh_token,
    });
    expect(afterReuse.status).toBe(400);
    // A refresh token used twice, past its rotation's grace: the grant is revoked.
    const third = await approve(
      who,
      await who.ask(
        "GET",
        authorizeUrl(api, clientId, redirect, challenge, { state: "three", prompt: "consent" }),
      ),
    );
    const tokens = JSON.parse(
      (
        await token(port, {
          ...fields,
          code: third.searchParams.get("code") as string,
        })
      ).body,
    ) as { refresh_token: string };
    const refresh = (value: string) =>
      token(port, { grant_type: "refresh_token", client_id: clientId, refresh_token: value });
    const rotated = JSON.parse((await refresh(tokens.refresh_token)).body) as {
      refresh_token: string;
    };
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect((await refresh(tokens.refresh_token)).status).toBe(400);
    expect((await refresh(rotated.refresh_token)).status).toBe(400);
    // An oversized state is refused before anything is kept.
    const huge = await who.ask(
      "GET",
      authorizeUrl(api, clientId, redirect, challenge, { state: "s".repeat(2_000) }),
    );
    expect(huge.status).toBe(400);
    expect(huge.headers["location"]).toBeUndefined();
  }, 120_000);

  it("refuses a sign-out sent from any other origin", async () => {
    const who = new ApiBrowser(port, `api.localhost:${port}`);
    const page = await who.ask("GET", "/signin/dev/start?next=%2Fdevice");
    const toName = located(page);
    located(
      await who.ask("POST", "/signin/dev/name", {
        state: toName.searchParams.get("state") as string,
        name: "Ada",
      }),
    );
    const device = await who.ask("GET", "/device");
    expect(device.body).toContain("Signed in as");
    for (const origin of ["http://evil.example", `http://content.localhost:${port}`, "null"]) {
      const refused = await who.ask("POST", "/signout", {}, { origin });
      expect(refused.status, origin).toBe(403);
    }
    expect((await who.ask("GET", "/device")).body).toContain("Signed in as");
  }, 60_000);

  it("sets its cookies with the __Host- prefix, Secure, HttpOnly, SameSite and the root path", async () => {
    // A server whose origins are https (behind its TLS terminator, as deployed).
    const tlsPort = await freePort();
    const tls = await startServer({
      data: tempDir("security-tls"),
      port: tlsPort,
      config: testConfig(tlsPort, {
        apiOrigin: `https://api.localhost:${tlsPort}`,
        scheme: "https",
      }),
    });
    stops.push(() => stopServer(tls));
    expect(tls.status.status, tls.stderr()).toBe("started");
    const host = `api.localhost:${tlsPort}`;
    const origin = `https://${host}`;
    // A browser: it keeps what each answer sets and sends it back.
    const jar = new Map<string, string>();
    const keep = (reply: Awaited<ReturnType<typeof send>>) => {
      const set = reply.headers["set-cookie"];
      for (const line of Array.isArray(set) ? set : set ? [set] : []) {
        const pair = line.split(";")[0] as string;
        jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
      }
      return reply;
    };
    const cookie = () => [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const started = keep(await send(tlsPort, host, "/signin/dev/start?next=%2Fdevice"));
    const state = new URL(String(started.headers["location"]), origin).searchParams.get("state");
    const signedIn = keep(
      await send(tlsPort, host, "/signin/dev/name", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", origin, cookie: cookie() },
        body: new URLSearchParams({ state: state as string, name: "Ada" }).toString(),
      }),
    );
    const appearance = keep(
      await send(tlsPort, host, "/_mostra/appearance", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", origin, cookie: cookie() },
        body: new URLSearchParams({ appearance: "dark", next: "/device" }).toString(),
      }),
    );
    const cookies = [started, signedIn, appearance].flatMap((reply) => {
      const set = reply.headers["set-cookie"];
      return Array.isArray(set) ? set : set ? [set] : [];
    });
    expect(signedIn.status, signedIn.body).toBe(303);
    // The sign-in's own, the session's and the appearance's.
    expect(cookies.length).toBeGreaterThanOrEqual(3);
    for (const cookie of cookies) {
      const lower = cookie.toLowerCase();
      expect(cookie, cookie).toMatch(/^__Host-/);
      expect(lower, cookie).toContain("; secure");
      expect(lower, cookie).toContain("; path=/");
      expect(lower, cookie).toMatch(/; samesite=(lax|strict)/);
      expect(lower, cookie).not.toContain("domain=");
    }
    // The session's cookie is out of every page script's reach.
    expect(cookies.some((cookie) => /httponly/i.test(cookie))).toBe(true);
    // A hosted page's origins set none.
    const content = await send(tlsPort, `content.localhost:${tlsPort}`, "/");
    expect(content.headers["set-cookie"]).toBeUndefined();
  }, 120_000);

  it("tells a malformed request nothing of its stack, its paths or its configuration", async () => {
    const secrets = [data, OPERATOR, server.status.address ?? ""].filter((value) => value !== "");
    const answers: { label: string; text: string }[] = [];
    const ask = async (
      label: string,
      path: string,
      init: Parameters<typeof send>[3] = {},
      host = `api.localhost:${port}`,
    ) => {
      const reply = await send(port, host, path, init);
      answers.push({
        label,
        text: `${reply.status} ${JSON.stringify(reply.headers)} ${reply.body}`,
      });
    };
    await ask("bad JSON", "/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    await ask("wrong type", "/oauth/register", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "x",
    });
    await ask("bad escape", "/oauth/authorize?client_id=%E0%A4%A&redirect_uri=%");
    await ask("traversal", "/../../etc/passwd");
    await ask("token form", "/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "grant_type=%ZZ&code=\u0000",
    });
    await ask("bad bearer", "/mcp", {
      method: "POST",
      headers: { authorization: "Bearer \u00ff\u00fe", "content-type": "application/json" },
      body: "[]",
    });
    await ask("unknown host", "/", {}, "elsewhere.example");
    await ask(
      "shell junk",
      "/a/rte_%00/_mostra/session",
      {
        method: "POST",
        headers: { "content-type": "application/json", origin: `http://content.localhost:${port}` },
        body: '{"token":',
      },
      `content.localhost:${port}`,
    );
    for (const text of [
      "GET /\u00ff HTTP/1.1\r\nHost: api.localhost\r\n\r\n",
      "BREW /coffee HTTP/1.1\r\nHost: api.localhost\r\n\r\n",
      "GET / HTTP/1.1\r\nHost: api.localhost\r\nContent-Length: -1\r\n\r\n",
    ]) {
      const reply = await raw(port, text);
      answers.push({ label: JSON.stringify(text.split("\r\n")[0]), text: reply.text });
    }
    expect(answers).toHaveLength(11);
    for (const { label, text } of answers) {
      expect(text, label).toMatch(/^(HTTP\/1\.1 )?[45]\d\d/);
      expect(revealing(text, secrets), `${label}: ${text}`).toBeUndefined();
    }
  }, 60_000);
});
