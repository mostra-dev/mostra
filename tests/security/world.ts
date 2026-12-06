/**
 * The world every access check runs in (MT-08): a real `mostra-runtime server` behind a trusted
 * proxy (so each request names its client's address), the fixture operator module, and two
 * accounts, Ada and Grace, each with a real owner daemon that shares a page of its own, and a desk
 * of their own on the server (a binding as that account) to mint, rotate and revoke links as an
 * owner's tools do. The runtime's own test support drives it: what the integration suites trust
 * is what this suite trusts.
 */
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { type ViewUrlParams, type ViewUrlResult, viewUrlMethod } from "@mostra/protocol";
import { expect } from "vitest";
import {
  type Binding,
  ownerInitialize,
  startBinding,
} from "../../packages/runtime/src/link/index.ts";
import { silentLog } from "../../packages/runtime/src/log.ts";
import { GatewayHome, ok } from "../../packages/runtime/test/gateway-home.ts";
import { mcpAccessToken } from "../../packages/runtime/test/oauth-support.ts";
import { control } from "../../packages/runtime/test/operator-support.ts";
import {
  deviceSignIn,
  freePort,
  loopbackFetch,
  ownerEnv,
  ownerSignIn,
  type RunningServer,
  type SignedIn,
  startServer,
  stopServer,
  testConfig,
} from "../../packages/runtime/test/server-support.ts";
import { tempDir } from "../../packages/runtime/test/support.ts";

/** A binding's open session: what an owner's tools call. */
type BindingSession = Awaited<ReturnType<Binding["ready"]>>;

/** The browser protocol's revision the hosted pages speak. */
export const REVISION = "2026-10-15";

const RUNTIME_TEST = new URL("../../packages/runtime/test/", import.meta.url);
const OPERATOR = fileURLToPath(new URL("fixtures/operator.mjs", RUNTIME_TEST));
const ACTIONS = fileURLToPath(new URL("fixtures/artifacts/actions", RUNTIME_TEST));

/** One account's side: its owner daemon, its page, its default link and its desk. */
export interface Account {
  readonly name: string;
  readonly owner: GatewayHome;
  readonly artifactId: string;
  readonly versionId: string;
  /** The page's source directory, to publish it again. */
  readonly dir: string;
  /** The page's default hosted link. */
  readonly url: string;
  /** The page's hosted route (`rte_…`). */
  readonly routeId: string;
  /** The account's own sign-in on the server, for its desk and its files. */
  readonly signedIn: SignedIn;
  /** A binding as the account: what an owner's tools call on its hosted home. */
  readonly desk: BindingSession;
  /** Mints a link to the account's page. */
  mint(params?: Omit<ViewUrlParams, "artifact">): Promise<ViewUrlResult>;
}

/** The running world. */
export interface World {
  readonly port: number;
  /** The API origin. */
  readonly api: string;
  /** The hosted shell's origin (the user-content domain's apex). */
  readonly apex: string;
  readonly data: string;
  readonly operator: ReturnType<typeof control>;
  readonly ada: Account;
  readonly grace: Account;
  /** An MCP client signed in as `name`, through the server's own consent. */
  mcp(name: string): Promise<Client>;
  stop(): Promise<void>;
}

/**
 * A page of the `actions` fixture with a field, a once-per-viewer submission, and the action rule
 * given: `link` lets anyone with the link run its actions, `signed-in` (the default) only people
 * who signed in or were invited.
 */
function page(id: string, title: string, actions: "link" | "signed-in"): string {
  const dir = join(tempDir(`security-${title.toLowerCase()}`), "page");
  cpSync(ACTIONS, dir, { recursive: true });
  writeFileSync(
    join(dir, "index.tsx"),
    `import { defineArtifact, useField } from "@mostra/react";
import { echo, slow } from "./actions";

export const artifact = defineArtifact({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  submission: { policy: "once", scope: "per-viewer" },
  hosted: { actions: ${JSON.stringify(actions)} },
});

export default function Page() {
  const [note, setNote] = useField<string>("note", { defaultValue: "" });
  return (
    <main>
      <h1>${title}</h1>
      <input aria-label="Note" value={note} onChange={(event) => setNote(event.target.value)} />
      <button type="button" onClick={() => void echo(note)}>Echo</button>
      <button type="button" onClick={() => void slow(10)}>Slow</button>
    </main>
  );
}
`,
  );
  return dir;
}

/** The route a hosted link names. */
export function routeOf(url: string): string {
  return (/\/a\/(rte_[0-9A-Z]{26})/.exec(new URL(url).pathname) as RegExpExecArray)[1] as string;
}

/** Starts the world: the server, its operator, and Ada's and Grace's pages. */
export async function startWorld(): Promise<World> {
  const port = await freePort();
  const controlPort = await freePort();
  const data = tempDir("security-data");
  const server: RunningServer = await startServer({
    data,
    port,
    config: testConfig(port, { operator: OPERATOR, trustedProxies: ["127.0.0.1", "::1"] }),
    env: { MOSTRA_TEST_OPERATOR_PORT: String(controlPort) },
  });
  expect(server.status.status, server.stderr()).toBe("started");
  const operator = control(controlPort);
  const bindings: Binding[] = [];
  const owners: GatewayHome[] = [];
  const clients: Client[] = [];

  const account = async (
    name: string,
    id: string,
    actions: "link" | "signed-in",
  ): Promise<Account> => {
    const owner = new GatewayHome();
    owners.push(owner);
    await owner.start({ env: ownerEnv(port) });
    await ownerSignIn(owner.client, port, name);
    const dir = page(id, name, actions);
    const published = ok<{ artifactId: string; versionId: string }>(
      await owner.client.call("artifact/publish", { source: { path: dir } }, 240_000),
    );
    const shared = ok<{ url: string }>(
      await owner.client.call(
        "share/start",
        { artifact: { artifactId: published.artifactId }, via: "remote" },
        60_000,
      ),
    );
    // The account's desk: a sign-in of its own (the development provider names the same account
    // by the same name), bound as an owner's tools are.
    const signedIn = await deviceSignIn(port, name);
    const binding = startBinding({
      server: `http://api.localhost:${port}`,
      connectTo: { host: "127.0.0.1", port },
      accessToken: async () => signedIn.accessToken,
      initialize: () =>
        ownerInitialize({
          name: "mostra-security-desk",
          version: "0.0.0",
          instanceId: signedIn.instanceId,
          relayMark: 0,
        }),
      onRequest: () => ({ accepted: true }),
      log: silentLog,
    });
    bindings.push(binding);
    const desk = await binding.ready();
    return {
      name,
      owner,
      artifactId: published.artifactId,
      versionId: published.versionId,
      dir,
      url: shared.url,
      routeId: routeOf(shared.url),
      signedIn,
      desk,
      mint: (params = {}) =>
        desk.call(viewUrlMethod, { artifact: { artifactId: published.artifactId }, ...params }),
    };
  };

  const ada = await account("Ada", "art_01M8PQSECADA00000000000000", "link");
  const grace = await account("Grace", "art_01M8PQSECGRACE000000000000", "signed-in");

  return {
    port,
    api: `http://api.localhost:${port}`,
    apex: `http://content.localhost:${port}`,
    data,
    operator,
    ada,
    grace,
    async mcp(name) {
      const token = await mcpAccessToken(port, name);
      const client = new Client({ name: "security-test", version: "1.0.0" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`http://api.localhost:${port}/mcp`), {
          requestInit: { headers: { Authorization: `Bearer ${token}` } },
          fetch: loopbackFetch,
        }),
      );
      clients.push(client);
      return client;
    },
    async stop() {
      for (const client of clients) await client.close().catch(() => undefined);
      for (const binding of bindings) await binding.stop();
      for (const owner of owners) await owner.stop();
      await stopServer(server);
    },
  };
}

/** A tool's answer: its text, and whether it is an error. */
export async function tool(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ text: string; isError: boolean }> {
  const result = await client.callTool({ name, arguments: args }, { timeout: 120_000 });
  const content = result.content as { type: string; text?: string }[];
  return {
    text: content.find((part) => part.type === "text")?.text ?? "",
    isError: result.isError === true,
  };
}

/** A refusal with every ID it names replaced, so two refusals compare by what they say. */
export function shape(text: string): string {
  return text.replace(/\b(art|rte|ver|tok|vw|vwr|run|sub|lnk)_[0-9A-HJKMNP-TV-Z]{26}\b/g, "$1_*");
}
