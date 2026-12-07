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
 *   the server's memory for long (AJ-60);
 * - one page holds at most `threadsPerArtifact` comment threads, and its comments at most
 *   `commentBytesPerArtifact` (AJ-36).
 */
import { cpSync, readdirSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CommentId, MutationId, ThreadId } from "@mostra/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, type Opened, openLink } from "../browser-client.ts";
import { GatewayHome, ok } from "../gateway-home.ts";
import { control } from "../operator-support.ts";
import { tinyPng } from "../png.ts";
import {
  freePort,
  ownerEnv,
  ownerSignIn,
  startServer,
  stopServer,
  testConfig,
} from "../server-support.ts";
import { connectTo, eventually, initializeParams, tempDir } from "../support.ts";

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
async function hosting(bounds: Record<string, unknown>, env: NodeJS.ProcessEnv = {}) {
  const port = await freePort();
  const controlPort = await freePort();
  const data = tempDir("storage-data");
  const server = await startServer({
    data,
    port,
    config: testConfig(port, { operator: OPERATOR, bounds }),
    env: {
      MOSTRA_TEST_OPERATOR_PORT: String(controlPort),
      MOSTRA_TEST_METER_WINDOW_MS: "300",
      ...env,
    },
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
  return { server, owner, url, artifactId, data, operator: control(controlPort) };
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
    // The page itself, and the shell, still read the values in their own draft's events: the
    // shell judges required answers and the page syncs its tabs from them (every version's runtime
    // reads `value`).
    const polled = await browser.fetchJson(
      opened.frameOrigin,
      `/_mostra/v/${REVISION}/events/poll?view=${opened.viewId}&wait=0&cursor=0`,
    );
    expect(polled.status, polled.body).toBe(200);
    expect(polled.body).toContain(`${marker}-4`);
    expect(polled.body).not.toContain('"digest"');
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

  // Windows' loopback takes a whole answer into the paused reader's own receive buffers, so the
  // server never holds it unsent and no reader looks slow there: the rule's logic is held on
  // every platform by `test/unit/readers.test.ts`.
  it.skipIf(process.platform === "win32")(
    "drops an answer whose reader stopped reading, and bounds what one address's unread answers hold (AJ-60)",
    async () => {
      const browser = new Browser();
      const opened = await openLink(browser, hosted.url);
      // A large draft (eight fields of 900 KB): every poll without a cursor answers it in its
      // snapshot, more than the loopback's buffers take.
      for (let n = 0; n < 8; n += 1) {
        const answer = await browser.fetchJson(
          opened.frameOrigin,
          `/_mostra/v/${REVISION}/fields`,
          {
            body: {
              mutationId: MutationId.create(),
              scope: "viewer",
              baseRevision: seenRevision.get(opened.viewId) ?? "0",
              viewId: opened.viewId,
              ops: [{ id: `part${n}`, value: `${n}`.repeat(900_000) }],
            },
            csrf: opened.frameCsrf,
          },
        );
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
      // arrives whole. A reader at the same address that reads, while those still wait, gets its
      // answer whole (an office's colleague), and so does one after them.
      const waiting = Promise.all(Array.from({ length: 12 }, () => unread(6_000)));
      const poll = () =>
        browser.fetchJson(
          opened.frameOrigin,
          `/_mostra/v/${REVISION}/events/poll?view=${opened.viewId}&wait=0`,
          { signal: AbortSignal.timeout(30_000) },
        );
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      const beside = await poll();
      expect(beside.status).toBe(200);
      expect(beside.body.length).toBeGreaterThan(7_000_000);
      for (const answer of await waiting) {
        expect(answer.full === undefined || answer.bytes < answer.full).toBe(true);
      }
      const read = await poll();
      expect(read.status).toBe(200);
      expect(read.body.length).toBeGreaterThan(7_000_000);
    },
    120_000,
  );
});

describe("what one page's comments hold (MT-08)", () => {
  let hosted: Awaited<ReturnType<typeof hosting>>;

  beforeAll(async () => {
    hosted = await hosting({ threadsPerArtifact: 3, commentBytesPerArtifact: 8_000 });
  }, 300_000);

  afterAll(async () => {
    await hosted.owner.stop();
    await stopServer(hosted.server);
  });

  /** One new visitor's thread, with `text`. */
  const thread = async (text: string) => {
    const browser = new Browser();
    const opened = await openLink(browser, hosted.url);
    const api = `${new URL(hosted.url).pathname}/_mostra/v/${REVISION}`;
    const threadId = ThreadId.create();
    const made = await browser.fetchJson(opened.link.shell, `${api}/review/threads`, {
      body: {
        viewId: opened.viewId,
        threadId,
        commentId: CommentId.create(),
        anchor: {
          rect: { x: 1, y: 1, width: 10, height: 10 },
          viewport: { width: 1280, height: 800, dpr: 1 },
        },
        text,
      },
      csrf: opened.shellCsrf,
    });
    return { made, browser, opened, api, threadId };
  };

  it("refuses a thread past the page's threads, and a comment past its comments' bytes (AJ-36)", async () => {
    const first = await thread("one");
    expect(first.made.status, first.made.body).toBe(200);
    // A reply that would take the page's comments past their bytes.
    const long = await first.browser.fetchJson(
      first.opened.link.shell,
      `${first.api}/review/threads/${first.threadId}/comments`,
      {
        body: {
          viewId: first.opened.viewId,
          commentId: CommentId.create(),
          text: "w".repeat(9_000),
        },
        csrf: first.opened.shellCsrf,
      },
    );
    expect(long.status).toBe(507);
    expect(long.body).toContain("commentBytesPerArtifact");
    expect((await thread("two")).made.status).toBe(200);
    expect((await thread("three")).made.status).toBe(200);
    const fourth = await thread("four");
    expect(fourth.made.status).toBe(507);
    expect(fourth.made.body).toContain("threadsPerArtifact");
  }, 120_000);
});

describe("what one crop may be (MT-08)", () => {
  let hosted: Awaited<ReturnType<typeof hosting>>;

  beforeAll(async () => {
    hosted = await hosting({ cropBytes: 2_048 });
  }, 300_000);

  afterAll(async () => {
    await hosted.owner.stop();
    await stopServer(hosted.server);
  });

  it("keeps no crop an owner answers past the crop's bytes (AJ-37)", async () => {
    // The owner's host answers its crops: here, a PNG larger than the server keeps.
    const host = await connectTo(hosted.owner.daemon.status.socket as string);
    try {
      ok(
        await host.call(
          "mostra/initialize",
          initializeParams({ client: { name: "crop-host", version: "1" }, ports: ["capture"] }),
        ),
      );
      const browser = new Browser();
      const opened = await openLink(browser, hosted.url);
      const api = `${new URL(hosted.url).pathname}/_mostra/v/${REVISION}`;
      const made = await browser.fetchJson(opened.link.shell, `${api}/review/threads`, {
        body: {
          viewId: opened.viewId,
          threadId: ThreadId.create(),
          commentId: CommentId.create(),
          anchor: {
            rect: { x: 1, y: 1, width: 10, height: 10 },
            viewport: { width: 1280, height: 800, dpr: 1 },
          },
          text: "This one.",
        },
        csrf: opened.shellCsrf,
      });
      expect(made.status, made.body).toBe(200);
      const big = tinyPng(64, 64, true);
      expect(big.length).toBeGreaterThan(2_048);
      // Every time it is asked (three attempts), the owner's host answers the same.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const call = await host.next(
          (message) => message.method === "port/capture.screenshot",
          60_000,
        );
        host.sendRaw(
          JSON.stringify({
            jsonrpc: "2.0",
            id: call.id,
            result: { png: big.toString("base64"), width: 64, height: 64 },
          }),
        );
      }
      await eventually(async () => {
        const threads = await browser.fetchJson(
          opened.link.shell,
          `${api}/review/threads?view=${opened.viewId}`,
        );
        return (
          threads.json<{ threads: { crop: { state: string } }[] }>().threads[0]?.crop.state ===
          "failed"
        );
      }, 60_000);
    } finally {
      host.close();
    }
  }, 180_000);
});

describe("one home's refused event (MT-08)", () => {
  let hosted: Awaited<ReturnType<typeof hosting>>;
  const grace = new GatewayHome();

  beforeAll(async () => {
    hosted = await hosting({});
  }, 300_000);

  afterAll(async () => {
    await grace.stop();
    await hosted.owner.stop();
    await stopServer(hosted.server);
  });

  it("holds back only its own home's later events, never another home's (AJ-44)", async () => {
    // The operator refuses events past 100 KB, as an intake that refuses large bodies would.
    await hosted.operator.set({ eventsRefuseOver: 100_000 });
    const port = Number(new URL(hosted.url).port);
    // Ada's page takes an answer whose event the operator refuses, again and again.
    const browser = new Browser();
    const opened = await openLink(browser, hosted.url);
    expect((await write(browser, opened, "x".repeat(300_000))).status).toBe(200);
    const api = `${new URL(hosted.url).pathname}/_mostra/v/${REVISION}`;
    const big = await browser.fetchJson(opened.link.shell, `${api}/submit`, {
      body: { viewId: opened.viewId, expectedRevision: seenRevision.get(opened.viewId) },
      csrf: opened.shellCsrf,
    });
    expect(big.status, big.body).toBe(200);
    // Grace, another account on the same server, takes an ordinary answer after it.
    await grace.start({ env: ownerEnv(port) });
    await ownerSignIn(grace.client, port, "Grace");
    const { artifactId } = ok<{ artifactId: string }>(
      await grace.client.call("artifact/publish", { source: { path: notePage() } }, 180_000),
    );
    const { url } = ok<{ url: string }>(
      await grace.client.call("share/start", { artifact: { artifactId }, via: "remote" }),
    );
    const other = new Browser();
    const visit = await openLink(other, url);
    expect((await write(other, visit, "small")).status).toBe(200);
    const small = await other.fetchJson(
      visit.link.shell,
      `${new URL(url).pathname}/_mostra/v/${REVISION}/submit`,
      {
        body: { viewId: visit.viewId, expectedRevision: seenRevision.get(visit.viewId) },
        csrf: visit.shellCsrf,
      },
    );
    expect(small.status, small.body).toBe(200);
    const submissionId = small.json<{ id: string }>().id;
    // Grace's answer reaches the operator while Ada's is still refused.
    await eventually(async () => {
      const delivered = await hosted.operator.calls("events");
      return delivered.some(
        (call) =>
          call.payload["kind"] === "submission.accepted" &&
          (call.payload["payload"] as { submission?: { id?: string } }).submission?.id ===
            submissionId,
      );
    }, 60_000);
    const refused = (await hosted.operator.calls("events.attempt")).filter(
      (call) => call.payload["kind"] === "submission.accepted",
    );
    expect(refused.length).toBeGreaterThanOrEqual(2);
    // Refused again and again while the operator takes others, Ada's event is set aside: her
    // home's next answer reaches the operator after it, and the operator can see and resend it.
    const later = await submitSmall(hosted.url);
    await eventually(async () => delivered(later), 90_000);
    const aside = (
      (await hosted.operator.handle("setAside")).json as {
        result: { id: string; port: string; kind?: string; reason: string }[];
      }
    ).result;
    expect(aside).toHaveLength(1);
    expect(aside[0]).toMatchObject({
      port: "events",
      kind: "submission.accepted",
      reason: "refused-while-others-delivered",
    });
    await hosted.operator.set({ eventsRefuseOver: null });
    expect(
      ((await hosted.operator.handle("redeliver", [aside[0]?.id])).json as { result: number })
        .result,
    ).toBe(1);
    const bigId = big.json<{ id: string }>().id;
    await eventually(async () => delivered(bigId), 60_000);
    expect(
      ((await hosted.operator.handle("setAside")).json as { result: unknown[] }).result,
    ).toHaveLength(0);
  }, 400_000);

  it("sets aside at once an event the operator refuses for good, holding nothing back (AJ-44)", async () => {
    await hosted.operator.set({ eventsRefuseOver: 100_000, eventsRefusePermanently: true });
    const browser = new Browser();
    const opened = await openLink(browser, hosted.url);
    expect((await write(browser, opened, "y".repeat(300_000))).status).toBe(200);
    const api = `${new URL(hosted.url).pathname}/_mostra/v/${REVISION}`;
    const big = await browser.fetchJson(opened.link.shell, `${api}/submit`, {
      body: { viewId: opened.viewId, expectedRevision: seenRevision.get(opened.viewId) },
      csrf: opened.shellCsrf,
    });
    expect(big.status, big.body).toBe(200);
    const later = await submitSmall(hosted.url);
    await eventually(async () => delivered(later), 60_000);
    const bigId = big.json<{ id: string }>().id;
    const aside = (
      (await hosted.operator.handle("setAside")).json as {
        result: { id: string; attempts: number; reason: string }[];
      }
    ).result;
    const refused = aside.find((entry) => entry.reason === "refused");
    expect(refused?.attempts).toBe(1);
    expect(await delivered(bigId)).toBe(false);
    // Set aside, it is tried no more until the operator asks for it again.
    const tries = async () =>
      (await hosted.operator.calls("events.attempt")).filter(
        (call) => call.payload["eventId"] === refused?.id,
      ).length;
    expect(await tries()).toBe(1);
    const before = await tries();
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    expect(await tries()).toBe(before);
    await hosted.operator.set({ eventsRefuseOver: null, eventsRefusePermanently: false });
  }, 300_000);

  /** A small answer on the hosted page from a new visitor: its submission's ID. */
  const submitSmall = async (url: string): Promise<string> => {
    const visitor = new Browser();
    const visit = await openLink(visitor, url);
    expect((await write(visitor, visit, "small")).status).toBe(200);
    const answered = await visitor.fetchJson(
      visit.link.shell,
      `${new URL(url).pathname}/_mostra/v/${REVISION}/submit`,
      {
        body: { viewId: visit.viewId, expectedRevision: seenRevision.get(visit.viewId) },
        csrf: visit.shellCsrf,
      },
    );
    expect(answered.status, answered.body).toBe(200);
    return answered.json<{ id: string }>().id;
  };

  /** Whether the operator took the `submission.accepted` of submission `id`. */
  const delivered = async (id: string): Promise<boolean> =>
    (await hosted.operator.calls("events")).some(
      (call) =>
        call.payload["kind"] === "submission.accepted" &&
        (call.payload["payload"] as { submission?: { id?: string } }).submission?.id === id,
    );
});

describe("version files nothing references (MT-08)", () => {
  let hosted: Awaited<ReturnType<typeof hosting>>;

  beforeAll(async () => {
    hosted = await hosting(
      {},
      { MOSTRA_TEST_FILE_GRACE_MS: "500", MOSTRA_TEST_SIGNIN_SWEEP_MS: "250" },
    );
  }, 300_000);

  afterAll(async () => {
    await hosted.owner.stop();
    await stopServer(hosted.server);
  });

  it("collects a removed page's files once no home references them (AJ-22)", async () => {
    const files = () =>
      readdirSync(join(hosted.data, "files")).filter((name) => /^[0-9a-f]{64}$/.test(name));
    expect(files().length).toBeGreaterThan(0);
    const routeId = (
      /\/a\/(rte_[0-9A-Z]{26})/.exec(new URL(hosted.url).pathname) as RegExpExecArray
    )[1];
    expect((await hosted.operator.handle("remove", routeId)).status).toBe(200);
    await eventually(async () => files().length === 0, 30_000);
  }, 120_000);
});
