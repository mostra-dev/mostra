/**
 * What viewers' answers may hold on a remote server (MT-08; the resource advisory, extending RM-08's
 * and RM-03's rows). A real `mostra-runtime server` with the fixture operator module and small
 * bounds, a real owner daemon, and anonymous visitors through the real front and gateway:
 *
 * - one page's drafts hold at most `draftBytesPerArtifact` together; a write past it is refused
 *   (507) and a write that shrinks a draft never is (AJ-56);
 * - a draft's change events name a value's digest, never the value, so rewriting a field grows
 *   nothing but the draft (AJ-56);
 * - a home's ledger holds at most `ledgerBytesPerHome`: past it what a viewer sends is refused
 *   before anything is kept, and the page still opens (AJ-57);
 * - new anonymous viewers from one address on one page past `newAnonymousViewers` are counted, for
 *   views and viewers, as one (AJ-14);
 * - an answer its reader stopped reading loses its connection, so unread answers hold nothing of
 *   the server's memory for long (AJ-60).
 */
import { cpSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MutationId } from "@mostra/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, type Opened, openLink } from "../browser-client.ts";
import { GatewayHome, ok } from "../gateway-home.ts";
import { control } from "../operator-support.ts";
import {
  freePort,
  ownerEnv,
  ownerSignIn,
  startServer,
  stopServer,
  testConfig,
} from "../server-support.ts";
import { eventually, tempDir } from "../support.ts";

const REVISION = "2026-10-15";
const OPERATOR = fileURLToPath(new URL("../fixtures/operator.mjs", import.meta.url));
const FIXTURES = new URL("../fixtures/artifacts/", import.meta.url);

/** A page with one free-text field, for anyone with its link. */
function notePage(): string {
  const dir = join(tempDir("storage-artifact"), "notes");
  cpSync(new URL("single-tsx", FIXTURES), dir, { recursive: true });
  writeFileSync(
    join(dir, "index.tsx"),
    `import { defineArtifact, useField } from "@mostra/react";

export const artifact = defineArtifact({
  title: "Notes",
  submission: { policy: "once", scope: "per-viewer" },
});

export default function Page() {
  const [note, setNote] = useField<string>("note", { defaultValue: "" });
  return <textarea aria-label="Note" value={note} onChange={(event) => setNote(event.target.value)} />;
}
`,
  );
  return dir;
}

/** A hosted server with `bounds`, an owner who shares the note page, and its link. */
async function hosting(bounds: Record<string, unknown>) {
  const port = await freePort();
  const controlPort = await freePort();
  const server = await startServer({
    data: tempDir("storage-data"),
    port,
    config: testConfig(port, { operator: OPERATOR, bounds }),
    env: { MOSTRA_TEST_OPERATOR_PORT: String(controlPort), MOSTRA_TEST_METER_WINDOW_MS: "300" },
  });
  expect(server.status.status, server.stderr()).toBe("started");
  const owner = new GatewayHome();
  await owner.start({ env: ownerEnv(port) });
  await ownerSignIn(owner.client, port, "Ada");
  const { artifactId } = ok<{ artifactId: string }>(
    await owner.client.call("artifact/publish", { source: { path: notePage() } }, 180_000),
  );
  const { url } = ok<{ url: string }>(
    await owner.client.call("share/start", { artifact: { artifactId }, via: "remote" }),
  );
  return { server, owner, url, artifactId, operator: control(controlPort) };
}

/** The draft revision each view last saw. */
const seenRevision = new Map<string, string>();

/** Writes the note, as the page would, from the revision it last saw. */
const write = async (browser: Browser, opened: Opened, text: string) => {
  const answer = await browser.fetchJson(opened.frameOrigin, `/_mostra/v/${REVISION}/fields`, {
    body: {
      mutationId: MutationId.create(),
      scope: "viewer",
      baseRevision: seenRevision.get(opened.viewId) ?? "0",
      viewId: opened.viewId,
      ops: [{ id: "note", value: text }],
    },
    csrf: opened.frameCsrf,
  });
  if (answer.status === 200) {
    seenRevision.set(opened.viewId, answer.json<{ revision: string }>().revision);
  }
  return answer;
};

describe("what one page's drafts hold, and what their events keep (MT-08)", () => {
  let hosted: Awaited<ReturnType<typeof hosting>>;

  beforeAll(async () => {
    hosted = await hosting({
      draftBytesPerArtifact: 300_000,
      newAnonymousViewers: { count: 3, per: "1h" },
    });
  }, 300_000);

  afterAll(async () => {
    await hosted.owner.stop();
    await stopServer(hosted.server);
  });

  it("refuses a draft write past the page's drafts' bound, and never one that shrinks a draft (AJ-56)", async () => {
    const first = new Browser();
    const one = await openLink(first, hosted.url);
    expect((await write(first, one, "a".repeat(200_000))).status).toBe(200);
    const second = new Browser();
    const two = await openLink(second, hosted.url);
    const refused = await write(second, two, "b".repeat(200_000));
    expect(refused.status).toBe(507);
    expect(refused.body).toContain("MOSTRA_REMOTE_STORAGE_FULL");
    expect(refused.body).toContain("draftBytesPerArtifact");
    // Room again once the first draft shrinks; a shrinking write is never refused.
    expect((await write(first, one, "a")).status).toBe(200);
    expect((await write(second, two, "b".repeat(200_000))).status).toBe(200);
  }, 120_000);

  it("names a draft value's digest in its change event, never the value (AJ-56)", async () => {
    const browser = new Browser();
    const opened = await openLink(browser, hosted.url);
    const marker = `marker-${"z".repeat(64)}`;
    for (let n = 0; n < 5; n += 1) {
      expect((await write(browser, opened, `${marker}-${n}`)).status).toBe(200);
    }
    // The owner follows the hosted home's events: what reached it names digests only.
    let seen = "";
    await eventually(async () => {
      seen = JSON.stringify(
        ok(
          await hosted.owner.client.call("events/read", {
            artifact: { artifactId: hosted.artifactId },
            filter: { types: ["draft.changed"] },
          }),
        ),
      );
      return (seen.match(/"digest"/g)?.length ?? 0) >= 5;
    }, 30_000);
    expect(seen).not.toContain(marker);
    expect(seen).toMatch(/"digest":"[0-9a-f]{64}"/);
  }, 120_000);

  it("counts new anonymous viewers from one address past its bound as one (AJ-14)", async () => {
    await hosted.operator.set({ metering: "ok" });
    for (let n = 0; n < 8; n += 1) await openLink(new Browser(), hosted.url);
    let keys = new Set<string>();
    await eventually(async () => {
      const counters = (await hosted.operator.calls("metering")).flatMap(
        (call) =>
          call.payload["counters"] as { name: string; dimensions?: Record<string, string> }[],
      );
      keys = new Set(
        counters
          .filter((counter) => counter.name === "views")
          .map((counter) => counter.dimensions?.["viewerKey"] ?? ""),
      );
      return keys.size >= 4;
    }, 30_000);
    // Every window since has been sent (300 ms each); the earlier cases' three visitors used the
    // address's bound, so the eight new ones count as one more.
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    const counters = (await hosted.operator.calls("metering")).flatMap(
      (call) => call.payload["counters"] as { name: string; dimensions?: Record<string, string> }[],
    );
    keys = new Set(
      counters
        .filter((counter) => counter.name === "views")
        .map((counter) => counter.dimensions?.["viewerKey"] ?? ""),
    );
    expect(keys.size).toBe(4);
  }, 120_000);
});

describe("what one home's ledger holds (MT-08)", () => {
  let hosted: Awaited<ReturnType<typeof hosting>>;

  beforeAll(async () => {
    hosted = await hosting({ ledgerBytesPerHome: 4 * 1024 * 1024 });
  }, 300_000);

  afterAll(async () => {
    await hosted.owner.stop();
    await stopServer(hosted.server);
  });

  it("refuses what a viewer sends once the home's ledger holds its bound, and the page still opens (AJ-57)", async () => {
    let refused: { status: number; body: string } | undefined;
    for (let n = 0; n < 40 && refused === undefined; n += 1) {
      const browser = new Browser();
      const opened = await openLink(browser, hosted.url);
      const answer = await write(browser, opened, `${n}`.repeat(400_000));
      if (answer.status !== 200) refused = answer;
      // The size is read at most once a second.
      await new Promise((resolve) => setTimeout(resolve, 1_100));
    }
    expect(refused?.status).toBe(507);
    expect(refused?.body).toContain("ledgerBytesPerHome");
    // Viewing goes on.
    const viewer = new Browser();
    const opened = await openLink(viewer, hosted.url);
    expect(opened.viewId).toMatch(/^vw_/);
    expect((await write(viewer, opened, "more")).status).toBe(507);
  }, 300_000);
});

describe("readers who don't read (MT-08)", () => {
  let hosted: Awaited<ReturnType<typeof hosting>>;

  beforeAll(async () => {
    hosted = await hosting({ slowReaderSeconds: 2, pendingBytesPerClient: 8 * 1024 * 1024 });
  }, 300_000);

  afterAll(async () => {
    await hosted.owner.stop();
    await stopServer(hosted.server);
  });

  it("drops an answer whose reader stopped reading, and bounds what one address's unread answers hold (AJ-60)", async () => {
    const browser = new Browser();
    const opened = await openLink(browser, hosted.url);
    // A large draft (eight fields of 900 KB): every poll without a cursor answers it in its
    // snapshot, more than the loopback's buffers take.
    for (let n = 0; n < 8; n += 1) {
      const answer = await browser.fetchJson(opened.frameOrigin, `/_mostra/v/${REVISION}/fields`, {
        body: {
          mutationId: MutationId.create(),
          scope: "viewer",
          baseRevision: seenRevision.get(opened.viewId) ?? "0",
          viewId: opened.viewId,
          ops: [{ id: `part${n}`, value: `${n}`.repeat(900_000) }],
        },
        csrf: opened.frameCsrf,
      });
      expect(answer.status, answer.body).toBe(200);
      seenRevision.set(opened.viewId, answer.json<{ revision: string }>().revision);
    }
    const frame = new URL(opened.frameOrigin);
    const secret = browser.frames.get(opened.frameOrigin) as string;
    const port = Number(frame.port);
    /** Asks for a poll and reads nothing for `pauseMs`, then reads what is left: the bytes it got. */
    const unread = (pauseMs: number) =>
      new Promise<{ bytes: number; full: number | undefined }>((resolve) => {
        const socket = connect({ host: "127.0.0.1", port });
        let bytes = 0;
        let head = "";
        socket.on("connect", () => {
          socket.write(
            `GET /_mostra/v/${REVISION}/events/poll?view=${opened.viewId}&wait=0 HTTP/1.1\r\n` +
              `host: ${frame.host}\r\nx-mostra-frame: ${secret}\r\nsec-fetch-site: same-origin\r\n` +
              "sec-fetch-mode: cors\r\nsec-fetch-dest: empty\r\n\r\n",
          );
          socket.pause();
          setTimeout(() => socket.resume(), pauseMs);
        });
        socket.on("data", (chunk: Buffer) => {
          if (head.length < 4096) head += chunk.toString("latin1");
          bytes += chunk.length;
        });
        const done = () => {
          const length = /content-length: (\d+)/i.exec(head)?.[1];
          resolve({ bytes, full: length === undefined ? undefined : Number(length) });
        };
        socket.on("close", done);
        socket.on("error", () => undefined);
        setTimeout(() => socket.destroy(), pauseMs + 10_000);
      });
    // Twelve unread answers of about 7 MB each from one address, read only after 6 s: the
    // server dropped every one (its reader too slow, and the address past its bound), so none
    // arrives whole. A reader that reads gets its answer whole.
    const answers = await Promise.all(Array.from({ length: 12 }, () => unread(6_000)));
    for (const answer of answers) {
      expect(answer.full === undefined || answer.bytes < answer.full).toBe(true);
    }
    const read = await browser.fetchJson(
      opened.frameOrigin,
      `/_mostra/v/${REVISION}/events/poll?view=${opened.viewId}&wait=0`,
    );
    expect(read.status).toBe(200);
    expect(read.body.length).toBeGreaterThan(7_000_000);
  }, 120_000);
});
