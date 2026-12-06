/**
 * The review layer through the real daemon and gateway (WP-20; RV-02, RV-05, HO-11, CO-06): a
 * host's `capture` port supplies the crop a comment stores and its `reviews` port mirrors each
 * thread; the shell's review routes start, resolve and reopen threads; each page sees only the
 * threads it may; a mention raises one host-only event naming the mentioned viewer; and
 * `review/export` writes Markdown and JSON whose crop paths exist.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BROWSER_PROTOCOL_REVISION,
  CommentId,
  portCaptureScreenshotMethod,
  portReviewsMirrorMethod,
  ThreadId,
} from "@mostra/protocol";
import { PNG } from "pngjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, type Opened, openLink } from "../browser-client.ts";
import { GatewayHome, ok, type Receipt } from "../gateway-home.ts";
import {
  connectTo,
  initializeParams,
  type LineClient,
  type Message,
  playwrightBrowsers,
  tempDir,
} from "../support.ts";

/** A 2×1 PNG: one blue pixel, one red. */
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGNQ2f+fgYGBAQAJ7AJ7ZbB2WAAAAABJRU5ErkJggg==";

/** A message from the instance, its params read. */
type Call = Message & { readonly params?: unknown };

const answer = (client: LineClient, message: Message, result: unknown): void =>
  client.sendRaw(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));

interface PageThreads {
  readonly threads: { id: string; crop: { state: string } }[];
  readonly people: { key: string; name?: string; self?: boolean }[];
}

/** One page of the artifact, as its shell calls the review routes. */
class Page {
  readonly browser: Browser;
  readonly opened: Opened;

  constructor(browser: Browser, opened: Opened) {
    this.browser = browser;
    this.opened = opened;
  }

  static async open(url: string): Promise<Page> {
    const browser = new Browser();
    return new Page(browser, await openLink(browser, url));
  }

  path(rest: string): string {
    return `/a/${this.opened.link.artifactId}/_mostra/v/${BROWSER_PROTOCOL_REVISION}/review${rest}`;
  }

  async threads(): Promise<PageThreads> {
    const read = await this.browser.fetchJson(
      this.opened.link.shell,
      this.path(`/threads?view=${this.opened.viewId}`),
    );
    expect(read.status, read.body).toBe(200);
    return read.json<PageThreads>();
  }

  post(rest: string, body: Record<string, unknown>) {
    return this.browser.fetchJson(this.opened.link.shell, this.path(rest), {
      csrf: this.opened.shellCsrf,
      body: { viewId: this.opened.viewId, ...body },
    });
  }

  start(text: string, extra: Record<string, unknown> = {}) {
    const threadId = ThreadId.create();
    const done = this.post("/threads", {
      threadId,
      commentId: CommentId.create(),
      anchor: {
        reviewId: "title",
        selectors: [
          { type: "CssSelector", value: "h1" },
          { type: "TextQuoteSelector", exact: "Hello" },
        ],
        rect: { x: 10, y: 20, width: 300, height: 40 },
        viewport: { width: 1280, height: 800, dpr: 2 },
        label: 'heading "Hello"',
      },
      text,
      ...extra,
    });
    return { threadId, done };
  }
}

describe("review: ports, routes, mentions and export (HO-11, CO-06, RV-05)", () => {
  const gateway = new GatewayHome();
  let receipt: Receipt;
  let host: LineClient;

  /** Answers the host's next capture call with the PNG, and every mirror as it comes. */
  const capture = async (threadId: string): Promise<void> => {
    const call = await host.next(
      (message: Call) =>
        message.method === "port/capture.screenshot" &&
        (message.params as { threadId: string }).threadId === threadId,
      20_000,
    );
    // What a host's typed handler reads: the method's own schema (the SDK and the crate check it).
    const parsed = portCaptureScreenshotMethod.params.safeParse((call as Call).params);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    answer(host, call, { png: PNG_BASE64, width: 2, height: 1 });
  };

  /**
   * Answers the host's mirror calls for a thread, in order, until one shows `until`: a host answers
   * each, and the next waits for the answer (best effort, coalesced).
   */
  const mirrored = async (
    threadId: string,
    until: (thread: {
      status: string;
      messages: { text: string }[];
      crop: { path: string; state?: string };
    }) => boolean,
  ): Promise<{
    kind: string;
    artifactId: string;
    thread: {
      status: string;
      messages: { text: string }[];
      crop: { path: string; state?: string };
    };
  }> => {
    for (;;) {
      const call = (await host.next(
        (message: Call) =>
          message.method === "port/reviews.mirror" &&
          (message.params as { thread?: { threadId: string } }).thread?.threadId === threadId,
        20_000,
      )) as Call;
      const parsed = portReviewsMirrorMethod.params.safeParse(call.params);
      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
      answer(host, call, {});
      const params = call.params as {
        kind: string;
        artifactId: string;
        thread: {
          status: string;
          messages: { text: string }[];
          crop: { path: string; state?: string };
        };
      };
      if (until(params.thread)) return params;
    }
  };

  beforeAll(async () => {
    await gateway.start();
    receipt = await gateway.publish("single-tsx", "page.tsx");
    host = await connectTo(gateway.daemon.status.socket as string);
    ok(
      await host.call(
        "mostra/initialize",
        initializeParams({
          client: { name: "review-host", version: "1" },
          ports: ["capture", "reviews"],
        }),
      ),
    );
  }, 180_000);
  afterAll(async () => {
    host?.close();
    await gateway.stop();
  });

  it("stores the crop the capture port supplies, mirrors each change, and exports it", async () => {
    const ada = await Page.open(
      (await gateway.link(receipt.artifactId, { viewer: { ref: "ada", name: "Ada" } })).url,
    );
    const { threadId, done } = ada.start("The title wraps.");
    await capture(threadId);
    const created = await done;
    expect(created.status, created.body).toBe(200);
    const params = await mirrored(
      threadId,
      (thread) => thread.messages[0]?.text === "The title wraps.",
    );
    expect(params.kind).toBe("thread");
    expect(params.artifactId).toBe(receipt.artifactId);
    expect(params.thread.messages[0]?.text).toBe("The title wraps.");

    let state = "pending";
    for (let tries = 0; tries < 100 && state !== "captured"; tries += 1) {
      state =
        (await ada.threads()).threads.find((entry) => entry.id === threadId)?.crop.state ?? "";
      if (state !== "captured") await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(state).toBe("captured");
    const image = await ada.browser.fetchJson(
      ada.opened.link.shell,
      ada.path(`/threads/${threadId}/crop`),
    );
    expect(image.status).toBe(200);
    expect(image.header("content-type")).toBe("image/png");

    for (const status of ["resolved", "open"] as const) {
      const changed = await ada.post(`/threads/${threadId}/status`, { status });
      expect(changed.status, changed.body).toBe(200);
      const mirror = await mirrored(threadId, (thread) => thread.status === status);
      // The mirror names the crop as results do: by its path in the home, which exists.
      expect(mirror.thread.crop.state ?? "captured").toBe("captured");
      expect(existsSync(mirror.thread.crop.path), mirror.thread.crop.path).toBe(true);
    }

    // review/export: JSON and Markdown name the crop by a path that exists.
    const exported = ok<{ content: string; threads: number; crops: number }>(
      await host.call("review/export", {
        artifact: { artifactId: receipt.artifactId },
        format: "json",
      }),
    );
    const review = JSON.parse(exported.content) as {
      comments: { threadId: string; crop: { path: string; width: number; height: number } }[];
    };
    const mine = review.comments.find((entry) => entry.threadId === threadId);
    expect(mine?.crop).toMatchObject({ width: 2, height: 1 });
    expect(readFileSync(mine?.crop.path ?? "").toString("base64")).toBe(PNG_BASE64);
    const markdown = ok<{ content: string }>(
      await host.call("review/export", {
        artifact: { artifactId: receipt.artifactId },
        format: "md",
      }),
    ).content;
    expect(markdown).toContain("The title wraps.");
    expect(markdown).toContain(mine?.crop.path ?? "?");
    expect(markdown).toContain("review ID `title`");
    const out = tempDir("review-export");
    const written = ok<{ path: string }>(
      await host.call("review/export", {
        artifact: { artifactId: receipt.artifactId },
        format: "md",
        out,
      }),
    );
    expect(written.path).toBe(join(out, "review.md"));
    expect(readFileSync(written.path, "utf8")).toContain(join(out, "crops", `${threadId}.png`));
    expect(existsSync(join(out, "crops", `${threadId}.png`))).toBe(true);
  }, 120_000);

  it("shows a page only its own threads, and raises one host-only event per mention (CO-06)", async () => {
    const grace = await Page.open(
      (await gateway.link(receipt.artifactId, { viewer: { ref: "grace", name: "Grace" } })).url,
    );
    const graceStart = grace.start("Grace's note.");
    await capture(graceStart.threadId);
    expect((await graceStart.done).status).toBe(200);
    // The owner (the home's own link) sees every thread and may mention whoever opened the page.
    const owner = await Page.open((await gateway.link(receipt.artifactId)).url);
    const seen = await owner.threads();
    expect(seen.threads.map((thread) => thread.id)).toContain(graceStart.threadId);
    const graceKey = seen.people.find((person) => person.name === "Grace")?.key;
    expect(graceKey).toMatch(/^vk_/);
    const mention = owner.start("@Grace can you look?", { mentions: [{ key: graceKey }] });
    await capture(mention.threadId);
    expect((await mention.done).status).toBe(200);
    // Grace's page shows the owner's thread, which mentions her.
    const graceSees = await grace.threads();
    expect(graceSees.threads.map((thread) => thread.id)).toContain(mention.threadId);
    // A third viewer sees neither.
    const alan = await Page.open(
      (await gateway.link(receipt.artifactId, { viewer: { ref: "alan", name: "Alan" } })).url,
    );
    expect((await alan.threads()).threads).toEqual([]);
    // One durable event names Grace for hosts; no page's stream carries it.
    const events = ok<{ events: { type: string; payload: Record<string, unknown> }[] }>(
      await host.call("events/read", {
        filter: { artifacts: [receipt.artifactId], types: ["review.mentioned"] },
      }),
    ).events;
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({
      threadId: mention.threadId,
      mentioned: { key: graceKey, name: "Grace", ref: "grace" },
    });
    // A mention of someone the page may not name is refused, and nothing is kept.
    const unknown = owner.start("@Nobody", { mentions: [{ key: "vk_000000000000000000000000" }] });
    const refused = await unknown.done;
    expect(refused.status).toBe(400);
    expect(refused.json<{ code: string }>().code).toBe("MOSTRA_REVIEW_MENTION_UNKNOWN");
  }, 120_000);
  it("records no submission for a link revoked while its submit waits for crops (finding 1)", async () => {
    const link = await gateway.link(receipt.artifactId, {
      viewer: { ref: "linus", name: "Linus" },
    });
    const linus = await Page.open(link.url);
    const { threadId, done } = linus.start("Waiting on its picture.");
    expect((await done).status).toBe(200);
    // The capture port hasn't answered: the submit waits for the crop (D183 item 2).
    const call = await host.next(
      (message: Call) =>
        message.method === "port/capture.screenshot" &&
        (message.params as { threadId: string }).threadId === threadId,
      20_000,
    );
    const submitting = linus.browser.fetchJson(
      linus.opened.link.shell,
      `/a/${receipt.artifactId}/_mostra/v/${BROWSER_PROTOCOL_REVISION}/submit`,
      {
        csrf: linus.opened.shellCsrf,
        body: { viewId: linus.opened.viewId, expectedRevision: "0" },
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    ok(await host.call("view/revoke", { tokenId: (link as { tokenId: string }).tokenId }));
    answer(host, call, { png: PNG_BASE64, width: 2, height: 1 });
    const submitted = await submitting;
    expect(submitted.status, submitted.body).toBe(410);
    expect(submitted.json<{ code: string }>().code).toBe("MOSTRA_HYGIENE_TOKEN_REVOKED");
    const events = ok<{ events: { type: string; payload: Record<string, unknown> }[] }>(
      await host.call("events/read", {
        filter: { artifacts: [receipt.artifactId], types: ["submission.created"] },
      }),
    ).events;
    expect(events).toEqual([]);
  }, 120_000);
});

describe("a crop shows the page as its viewer saw it, and runs none of its code (finding 2)", () => {
  const gateway = new GatewayHome();
  let receipt: Receipt;

  beforeAll(async () => {
    // The crops render in the verify runner's browser, kept under the person's own home.
    await gateway.start({ env: { PLAYWRIGHT_BROWSERS_PATH: playwrightBrowsers() } });
    receipt = await gateway.publish("crop-probe");
    // A value viewers saw, pushed (no producer makes it); `probe`'s producer has made none.
    ok(
      await gateway.client.call("live/push", {
        artifact: { artifactId: receipt.artifactId },
        key: "seen",
        value: "seeded",
      }),
    );
  }, 180_000);
  afterAll(async () => {
    await gateway.stop();
  });

  /** The colour at the middle of a thread's crop, which the probe paints in. */
  const middle = async (page: Page, threadId: string): Promise<[number, number, number]> => {
    let state = "pending";
    for (let tries = 0; tries < 600 && state === "pending"; tries += 1) {
      state =
        (await page.threads()).threads.find((entry) => entry.id === threadId)?.crop.state ?? "";
      if (state === "pending") await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(state).toBe("captured");
    const image = await page.browser.fetchJson(
      page.opened.link.shell,
      page.path(`/threads/${threadId}/crop`),
    );
    expect(image.status).toBe(200);
    const png = PNG.sync.read(image.bytes);
    const at = (Math.floor(png.height / 2) * png.width + Math.floor(png.width / 2)) * 4;
    return [png.data[at] ?? -1, png.data[at + 1] ?? -1, png.data[at + 2] ?? -1];
  };

  const probe = (page: Page) => {
    const { threadId, done } = page.start("On the probe.", {
      anchor: {
        reviewId: "probe",
        rect: { x: 40, y: 40, width: 480, height: 240 },
        viewport: { width: 1280, height: 800, dpr: 1 },
      },
    });
    return { threadId, done };
  };

  it("as the commenter, never the owner, with the live value seen and no server function run", async () => {
    const grace = await Page.open(
      (await gateway.link(receipt.artifactId, { viewer: { ref: "grace", name: "Grace" } })).url,
    );
    const mine = probe(grace);
    expect((await mine.done).status).toBe(200);
    // No server function ran (red 0), not as the owner (green 0), the value viewers saw (blue).
    expect(await middle(grace, mine.threadId)).toEqual([0, 0, 255]);

    // The owner's own comment shows the page as the owner sees it.
    const owner = await Page.open((await gateway.link(receipt.artifactId)).url);
    const theirs = probe(owner);
    expect((await theirs.done).status).toBe(200);
    expect(await middle(owner, theirs.threadId)).toEqual([0, 255, 255]);

    // Grace's crop shows her answers: the owner sees it, and Alan, who may see the thread under
    // no rule here, gets nothing; nor does anyone else get the picture.
    const ownerSees = await owner.threads();
    expect(ownerSees.threads.find((entry) => entry.id === mine.threadId)?.crop).not.toHaveProperty(
      "withheld",
    );
    const alan = await Page.open(
      (await gateway.link(receipt.artifactId, { viewer: { ref: "alan", name: "Alan" } })).url,
    );
    const refused = await alan.browser.fetchJson(
      alan.opened.link.shell,
      alan.path(`/threads/${mine.threadId}/crop`),
    );
    expect(refused.status).toBe(404);
  }, 240_000);

  it("of a place the page no longer shows fails, saying so, rather than showing another place (MT-09, #250)", async () => {
    const ada = await Page.open(
      (await gateway.link(receipt.artifactId, { viewer: { ref: "ada", name: "Ada" } })).url,
    );
    // Words the page doesn't hold, with the box they once stood in: that box holds other content.
    const { threadId, done } = ada.start("On words that are gone.", {
      anchor: {
        selectors: [{ type: "TextQuoteSelector", exact: "Words this page never held" }],
        rect: { x: 40, y: 40, width: 480, height: 240 },
        viewport: { width: 1280, height: 800, dpr: 1 },
      },
    });
    expect((await done).status).toBe(200);
    let crop: { state?: string; reason?: string } | undefined;
    for (let tries = 0; tries < 900; tries += 1) {
      crop = (await ada.threads()).threads.find((entry) => entry.id === threadId)?.crop;
      if (crop?.state !== "pending") break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(crop?.state).toBe("failed");
  }, 240_000);
});
