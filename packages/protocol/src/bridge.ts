/**
 * The shell ↔ artifact bridge (INTERFACES §5, ROUND-3 §8, SH-04): JSON-RPC 2.0 over
 * `postMessage`, shaped like MCP Apps so exporting an artifact as an MCP App only swaps the
 * transport. Both ends accept a message only when it comes from the one window they talk to, at
 * its exact origin, and only when it is a message of the bridge's set with valid params; anything
 * else is dropped (or, for a request from the right window, answered with an error). It has no
 * I/O of its own: the caller hands it the window objects.
 *
 * ```ts
 * // In the shell:
 * const bridge = connectBridge({
 *   side: "shell",
 *   receiver: window,
 *   peer: () => frame.contentWindow,
 *   peerOrigin: "http://127.0.0.1:23457",
 *   onRequest: (message, params) => (message === uiInitialize ? initializeResult : undefined),
 * });
 * ```
 */
import * as z from "zod";
import type { MethodDefinition } from "./method.ts";
import { AnchorLayer, AnchorRect, ReviewAnchor } from "./review.ts";
import { hostDiagnostic, JSON_RPC_ERROR_CODES, RpcError } from "./rpc/error.ts";
import { classifyMessage } from "./rpc/messages.ts";
import { RpcPeer } from "./rpc/peer.ts";
import { REVIEW_SET_ID_PATTERN, ViewContextWire } from "./view.ts";

/** Which end of the bridge: the trusted shell, or the artifact's frame. */
export type BridgeSide = "shell" | "artifact";

/** One message of the bridge's set. */
export interface BridgeMessage<P, R> {
  /** The JSON-RPC method name; MCP Apps' name where the concept exists. */
  readonly method: string;
  /** The side that sends it. */
  readonly from: BridgeSide;
  /** A request is answered; a notification isn't. */
  readonly kind: "request" | "notification";
  /** The schema of its params. */
  readonly params: z.ZodType<P>;
  /** The schema of a request's result (`z.undefined()` for notifications). */
  readonly result: z.ZodType<R>;
}

/** A bridge message of any params and result type. */
export type AnyBridgeMessage = BridgeMessage<unknown, unknown>;

/** The version of MCP Apps whose message shapes the bridge follows (VERIFIED_FACTS, MCP). */
export const MCP_APPS_PROTOCOL_VERSION = "2026-01-26";

/** An application's name and version (MCP's `Implementation`). */
export interface BridgeImplementation {
  /** A stable machine name, such as `mostra-shell`. */
  readonly name: string;
  /** Its release. */
  readonly version: string;
  /** A name for people. */
  readonly title?: string;
}

const Implementation: z.ZodType<BridgeImplementation> = z.looseObject({
  name: z.string(),
  version: z.string(),
  title: z.string().exactOptional(),
});

/** The params of `ui/initialize`: the artifact introduces itself (MCP Apps). */
export interface UiInitializeParams {
  /** The artifact's client runtime. */
  readonly appInfo: BridgeImplementation;
  /** What the artifact offers (MCP Apps' `McpUiAppCapabilities`). */
  readonly appCapabilities: Readonly<Record<string, unknown>>;
  /** The MCP Apps revision the artifact speaks, {@link MCP_APPS_PROTOCOL_VERSION}. */
  readonly protocolVersion: string;
  /**
   * What the page is (WP-07): the version whose build the frame loaded. An artifact origin serves
   * the version its frame session last entered (D98 item 5), so a frame reloaded after another
   * tab switched versions may hold another version than its view; the shell re-enters its own.
   */
  readonly mostra?: { readonly versionId: string };
}

/** What the shell tells the artifact about where it is shown (MCP Apps' `HostContext`). */
export interface BridgeHostContext {
  /** The viewer's color scheme. */
  readonly theme?: "light" | "dark";
  /** How the artifact is shown: the shell shows it `fullscreen`. */
  readonly displayMode?: "inline" | "fullscreen" | "pip";
  /** The display modes the shell offers. */
  readonly availableDisplayModes?: readonly string[];
  /** The viewer's language (BCP 47). */
  readonly locale?: string;
  /** The viewer's time zone (IANA). */
  readonly timeZone?: string;
  /** The kind of device. */
  readonly platform?: "web" | "desktop" | "mobile";
  /**
   * The host's look (MCP Apps' `styles`): its standardized CSS variables (`--color-*`, `--font-*`,
   * `--border-radius-*`). A page takes them only where its theme stack names `"host"` (D181
   * item 5); a host embedding Mostra sets them with `HomeConfig.look`.
   */
  readonly styles?: { readonly variables?: Readonly<Record<string, string>> };
  /** Further MCP Apps context, passed through. */
  readonly [key: string]: unknown;
}

/** The host's look's variables a bridge carries: a CSS custom property's name and its value. */
const HOST_VARIABLES = z
  .record(z.string().regex(/^--[A-Za-z0-9-]{1,64}$/), z.string().max(1024))
  .refine((variables) => Object.keys(variables).length <= 256, "at most 256 variables");

/** The result of `ui/initialize`: the shell introduces itself (MCP Apps). */
export interface UiInitializeResult {
  /** The MCP Apps revision both ends speak. */
  readonly protocolVersion: string;
  /** The shell. */
  readonly hostInfo: BridgeImplementation;
  /** What the shell offers (MCP Apps' `McpUiHostCapabilities`). */
  readonly hostCapabilities: Readonly<Record<string, unknown>>;
  /** Where and how the artifact is shown. */
  readonly hostContext: BridgeHostContext;
  /** Mostra's shell: the view this frame load is, and what the host allows in it (WP-07). */
  readonly mostra?: ViewContextWire;
}

/** `ui/initialize`: the artifact's first request, answered with the shell's context. */
export const uiInitialize: BridgeMessage<UiInitializeParams, UiInitializeResult> = {
  method: "ui/initialize",
  from: "artifact",
  kind: "request",
  params: z.looseObject({
    appInfo: Implementation,
    appCapabilities: z.record(z.string(), z.unknown()),
    protocolVersion: z.string().min(1),
    mostra: z.looseObject({ versionId: z.string().min(1).max(64) }).exactOptional(),
  }),
  result: z.looseObject({
    protocolVersion: z.string().min(1),
    hostInfo: Implementation,
    hostCapabilities: z.record(z.string(), z.unknown()),
    hostContext: z.looseObject({
      theme: z.enum(["light", "dark"]).exactOptional(),
      displayMode: z.enum(["inline", "fullscreen", "pip"]).exactOptional(),
      availableDisplayModes: z.array(z.string()).readonly().exactOptional(),
      locale: z.string().exactOptional(),
      timeZone: z.string().exactOptional(),
      platform: z.enum(["web", "desktop", "mobile"]).exactOptional(),
      styles: z.looseObject({ variables: HOST_VARIABLES.exactOptional() }).exactOptional(),
    }),
    mostra: ViewContextWire.exactOptional(),
  }),
};

/** `ui/notifications/initialized`: the artifact finished initializing; the shell may now send. */
export const uiInitialized: BridgeMessage<Readonly<Record<string, unknown>>, undefined> = {
  method: "ui/notifications/initialized",
  from: "artifact",
  kind: "notification",
  params: z.record(z.string(), z.unknown()),
  result: z.undefined(),
};

/** `ui/notifications/size-changed`: the artifact's rendered size (MCP Apps). */
export const uiSizeChanged: BridgeMessage<
  { readonly width?: number; readonly height?: number },
  undefined
> = {
  method: "ui/notifications/size-changed",
  from: "artifact",
  kind: "notification",
  params: z.looseObject({
    width: z.number().min(0).exactOptional(),
    height: z.number().min(0).exactOptional(),
  }),
  result: z.undefined(),
};

/**
 * The URL schemes `ui/open-link` opens: the web, mail and phone numbers. Anything else, such as
 * `javascript:` or `data:`, would run or show content in the shell's own context.
 */
export const OPEN_LINK_SCHEMES: readonly string[] = ["http:", "https:", "mailto:", "tel:"];

/**
 * `ui/open-link`: the artifact asks the shell to open a URL in a new tab (MCP Apps). The frame
 * can't navigate the viewer's tab itself (D98 item 7), so this is how an artifact sends the
 * viewer anywhere. `isError` is `true` when the shell couldn't open it.
 */
export const uiOpenLink: BridgeMessage<
  { readonly url: string },
  { readonly isError?: boolean; readonly [key: string]: unknown }
> = {
  method: "ui/open-link",
  from: "artifact",
  kind: "request",
  params: z.looseObject({ url: z.string().min(1).max(8192) }),
  result: z.looseObject({ isError: z.boolean().exactOptional() }),
};

/** `mostra/ready`: the artifact's page has rendered; `verify` waits for it (ROUND-3 §8). */
export const mostraReady: BridgeMessage<Readonly<Record<string, unknown>>, undefined> = {
  method: "mostra/ready",
  from: "artifact",
  kind: "notification",
  params: z.record(z.string(), z.unknown()),
  result: z.undefined(),
};

// ── Fields, pages, controls and versions (WP-07, INTERFACES §5, ROUND-3 §8) ──────────────

/** The page's save state, as the shell's rail shows it (D47). */
export type SaveState = "saved" | "saving" | "offline" | "conflict";

/** Why a field blocks a submit (INTERFACES §2.3). */
export interface SubmitBlocker {
  /** The field's ID. */
  readonly fieldId: string;
  /** Its label, when it has one. */
  readonly label?: string;
  /** `required` without a value, `invalid` by its `validate`, or a `conflict` not yet resolved. */
  readonly reason: "required" | "invalid" | "conflict";
}

/**
 * The longest label, validation message or other text a field carries over the bridge; a page
 * shortens longer ones before it sends them (Claude review finding 11).
 */
export const BRIDGE_TEXT_MAX = 1024;

/** The most fields or blockers one bridge message lists; a page sends those that matter first. */
export const BRIDGE_FIELDS_MAX = 10_000;

const SubmitBlockerSchema: z.ZodType<SubmitBlocker> = z.looseObject({
  fieldId: z.string().min(1).max(256),
  label: z.string().max(BRIDGE_TEXT_MAX).exactOptional(),
  reason: z.enum(["required", "invalid", "conflict"]),
});

/**
 * A field the page has mounted, with what the shell needs to list blockers by label (D52, D106).
 * The page reports it; the shell checks `required` against the draft it reads itself.
 */
export interface FieldRegistration {
  /** The field's ID. */
  readonly id: string;
  /** The label people see. */
  readonly label?: string;
  /** Whether a submit needs a value. */
  readonly required?: boolean;
  /** The viewer's draft or the artifact's shared state. */
  readonly scope: "viewer" | "artifact";
  /** Whether its value is kept out of events and logs. */
  readonly sensitive?: boolean;
  /** Its `validate` message for the current value, if any. */
  readonly error?: string;
  /** Whether it has a conflict the viewer hasn't resolved. */
  readonly conflict?: boolean;
}

/** The params of `mostra/fields`. */
export interface FieldsParams {
  /** Every mounted field, once per ID. */
  readonly fields: readonly FieldRegistration[];
  /** The page's save state. */
  readonly save: SaveState;
  /** Whether edits are waiting to be saved (typed, offline, or in the journal). */
  readonly unsaved: boolean;
  /**
   * `memory` when the page keeps the edits it hasn't sent only in memory: the browser's store
   * didn't open within its bound, or can't be used (MT-09, #222). The shell says so.
   */
  readonly journal?: "memory";
}

/**
 * `mostra/fields`: the page's mounted fields and save state, sent whenever they change, so the
 * shell lists blockers by label and its rail shows "Saving" and "Saved" (INTERFACES §5).
 */
export const mostraFields: BridgeMessage<FieldsParams, undefined> = {
  method: "mostra/fields",
  from: "artifact",
  kind: "notification",
  params: z.looseObject({
    fields: z
      .array(
        z.looseObject({
          id: z.string().min(1).max(256),
          label: z.string().max(BRIDGE_TEXT_MAX).exactOptional(),
          required: z.boolean().exactOptional(),
          scope: z.enum(["viewer", "artifact"]),
          sensitive: z.boolean().exactOptional(),
          error: z.string().max(BRIDGE_TEXT_MAX).exactOptional(),
          conflict: z.boolean().exactOptional(),
        }),
      )
      .max(BRIDGE_FIELDS_MAX)
      .readonly(),
    save: z.enum(["saved", "saving", "offline", "conflict"]),
    unsaved: z.boolean(),
    journal: z.literal("memory").exactOptional(),
  }),
  result: z.undefined(),
};

/**
 * `mostra/page`: the page the viewer is on, inside a `pages/` artifact (D57), so comments record
 * it (WP-20). `path` is the route's path with its search and hash, whatever the history mode.
 */
export const mostraPage: BridgeMessage<
  { readonly path: string; readonly title?: string },
  undefined
> = {
  method: "mostra/page",
  from: "artifact",
  kind: "notification",
  params: z.looseObject({
    path: z.string().min(1).max(2048),
    title: z.string().max(1024).exactOptional(),
  }),
  result: z.undefined(),
};

/** A trusted control the artifact asks the shell for (INTERFACES §5): the artifact asks, the shell decides. */
export type ControlRequest =
  | {
      /** Relabel the shell's trusted Submit, with an optional confirmation text. */
      readonly control: "submit";
      readonly label?: string;
      readonly confirm?: string;
    }
  | {
      /** Render a trusted Choose for a review set's candidates (D113). */
      readonly control: "choose";
      readonly reviewSetId: string;
      readonly candidates: readonly { readonly id: string; readonly label?: string }[];
      /** The candidate the page shows now, which Choose names. */
      readonly current?: string;
    }
  | {
      /** Withdraw an earlier request: the Submit label, or a review set's Choose. */
      readonly control: "release";
      readonly submit?: true;
      readonly reviewSetId?: string;
    };

/** The longest Submit label the shell renders: one short line. */
export const CONTROL_LABEL_MAX = 48;

/**
 * The longest candidate label a Choose request carries (#188): a label past the bar's room is
 * shortened where the bar shows it, never refused, so a long name keeps its trusted Choose.
 */
export const CHOICE_LABEL_MAX = 256;

/**
 * `mostra/controls.request`: the artifact asks the shell for a trusted control (D06, SH-02). The
 * shell renders it in its own origin, where the artifact can neither click nor reach it, and
 * answers whether it is shown: a control the host's policy leaves out is not (D108).
 */
export const mostraControlsRequest: BridgeMessage<ControlRequest, { readonly shown: boolean }> = {
  method: "mostra/controls.request",
  from: "artifact",
  kind: "request",
  params: z.discriminatedUnion("control", [
    z.looseObject({
      control: z.literal("submit"),
      label: z.string().min(1).max(CONTROL_LABEL_MAX).exactOptional(),
      confirm: z.string().min(1).max(500).exactOptional(),
    }),
    z.looseObject({
      control: z.literal("choose"),
      reviewSetId: z.string().regex(REVIEW_SET_ID_PATTERN),
      candidates: z
        .array(
          z.looseObject({
            id: z.string().min(1).max(256),
            label: z.string().max(CHOICE_LABEL_MAX).exactOptional(),
          }),
        )
        .min(1)
        .max(64)
        .readonly(),
      current: z.string().min(1).max(256).exactOptional(),
    }),
    z.looseObject({
      control: z.literal("release"),
      submit: z.literal(true).exactOptional(),
      reviewSetId: z.string().regex(REVIEW_SET_ID_PATTERN).exactOptional(),
    }),
  ]) as unknown as z.ZodType<ControlRequest>,
  result: z.looseObject({ shown: z.boolean() }),
};

/** What the page answers `mostra/flush`. */
export interface FlushResult {
  /** The viewer's draft revision once every save landed. */
  readonly revision: string;
  /** Whether edits still wait (offline, or a save failed). */
  readonly unsaved: boolean;
  /** What blocks a submit now: invalid values and open conflicts, and required fields the page sees empty. */
  readonly blockers: readonly SubmitBlocker[];
}

/**
 * `mostra/flush`: the shell asks the page to save everything now, before its trusted Submit or a
 * switch to a newer version (IN-02, D110). For a submit, the page first writes the defaults the
 * viewer saw. The shell checks the answer against the draft it reads itself.
 */
export const mostraFlush: BridgeMessage<{ readonly reason: "submit" | "switch" }, FlushResult> = {
  method: "mostra/flush",
  from: "shell",
  kind: "request",
  params: z.looseObject({ reason: z.enum(["submit", "switch"]) }),
  result: z.looseObject({
    revision: z.string().regex(/^(0|[1-9][0-9]{0,15})$/),
    unsaved: z.boolean(),
    blockers: z.array(SubmitBlockerSchema).max(BRIDGE_FIELDS_MAX).readonly(),
  }),
};

/** The params of `mostra/version.available`. */
export interface VersionAvailableParams {
  /** The newer version's ID. */
  readonly versionId: string;
  /** Its number. */
  readonly version: number;
  /** How many of the viewer's answers it doesn't carry over (D42). */
  readonly orphans: number;
}

/**
 * `mostra/version.available`: a newer version was published while the page is open (VR-04). The
 * shell always shows its own trusted banner; the page may show a notice too.
 */
export const mostraVersionAvailable: BridgeMessage<VersionAvailableParams, undefined> = {
  method: "mostra/version.available",
  from: "shell",
  kind: "notification",
  params: z.looseObject({
    versionId: z.string().min(1),
    version: z.int().min(1),
    orphans: z.int().min(0),
  }),
  result: z.undefined(),
};

/**
 * `ui/notifications/host-context-changed` (MCP Apps): part of where the page is shown changed, such
 * as the viewer switching the shell to dark; the page merges it into what `ui/initialize` gave.
 */
export const uiHostContextChanged: BridgeMessage<BridgeHostContext, undefined> = {
  method: "ui/notifications/host-context-changed",
  from: "shell",
  kind: "notification",
  params: z.looseObject({
    theme: z.enum(["light", "dark"]).exactOptional(),
    styles: z.looseObject({ variables: HOST_VARIABLES.exactOptional() }).exactOptional(),
  }),
  result: z.undefined(),
};

/** `mostra/field.focus`: the viewer picked a blocker in the shell; the page focuses that field. */
export const mostraFieldFocus: BridgeMessage<{ readonly id: string }, undefined> = {
  method: "mostra/field.focus",
  from: "shell",
  kind: "notification",
  params: z.looseObject({ id: z.string().min(1).max(256) }),
  result: z.undefined(),
};

/** The params of `mostra/frameSession.failed`. */
export interface FrameSessionFailedParams {
  /** `MOSTRA_HYGIENE_FRAME_SESSION`. */
  readonly code: string;
  /** What went wrong, for the shell to show. */
  readonly message: string;
  /**
   * Why: `unsupported` (this browser offers the frame no service worker, as in a private window),
   * `blocked` (the browser refused to install it), `conflict` (another service worker holds `/`
   * on the artifact's origin), or `refused` (the gateway refused the frame's entry).
   */
  readonly reason: "unsupported" | "blocked" | "conflict" | "refused" | (string & {});
}

/**
 * `mostra/frameSession.failed`: the worker-mode bootstrap page (D70, D158 item 5) couldn't start
 * the frame's session. It is sent before any client runtime runs, so the shell shows why instead
 * of a frame that never greets.
 */
export const mostraFrameSessionFailed: BridgeMessage<FrameSessionFailedParams, undefined> = {
  method: "mostra/frameSession.failed",
  from: "artifact",
  kind: "notification",
  params: z.looseObject({
    code: z.string().min(1).max(128),
    message: z.string().max(BRIDGE_TEXT_MAX),
    reason: z.string().min(1).max(64),
  }),
  result: z.undefined(),
};

/**
 * `mostra/frameSession.entered`: the worker-mode bootstrap page (D70, D158 item 5) has its
 * session and its service worker, and is loading the version. The shell's wait for the frame's
 * page starts here: the bootstrap's own load is not the page's (WP-13).
 */
export const mostraFrameSessionEntered: BridgeMessage<
  Readonly<Record<string, unknown>>,
  undefined
> = {
  method: "mostra/frameSession.entered",
  from: "artifact",
  kind: "notification",
  params: z.looseObject({}),
  result: z.undefined(),
};

// ── Review (WP-20, ROUND-3 §8, D23) ─────────────────────────────────────────────────────

/** What a page answers `mostra/review.hitTest`. */
export interface ReviewHit {
  /** The anchor of what is at the point, every layer the page knows; absent: nothing there. */
  readonly anchor?: ReviewAnchor;
  /** The target's box in the frame's viewport (CSS pixels), for the shell's highlight. */
  readonly rect?: AnchorRect;
}

/**
 * `mostra/review.hitTest`: the viewer pointed at the frame in the shell's comment mode; the page
 * says what is there (its anchor, every layer it knows: an anchor provider's data, the nearest
 * `data-review-id`, selectors, the box, a nested frame's own anchor). The shell owns the comment;
 * the page only describes the point. A page built before WP-20 doesn't answer, and the shell keeps
 * the point's coordinates alone.
 */
export const mostraReviewHitTest: BridgeMessage<
  {
    readonly x: number;
    readonly y: number;
    /** Describe the words the viewer selected, not what is at the point (`selection: true`). */
    readonly selection?: true;
  },
  ReviewHit
> = {
  method: "mostra/review.hitTest",
  from: "shell",
  kind: "request",
  params: z.looseObject({
    x: z.number().min(0).max(1e6),
    y: z.number().min(0).max(1e6),
    selection: z.literal(true).exactOptional(),
  }),
  result: z.looseObject({ anchor: ReviewAnchor.exactOptional(), rect: AnchorRect.exactOptional() }),
};

/** The most anchors one `mostra/review.track` names. */
export const REVIEW_TRACK_MAX = 2_000;

/**
 * `mostra/review.track`: the anchors whose pins the shell shows, by the thread's ID. The page
 * finds each and reports where it is now, and again whenever it moves (`mostra/review.positions`).
 * Each message replaces the one before.
 */
export const mostraReviewTrack: BridgeMessage<
  { readonly anchors: readonly { readonly id: string; readonly anchor: ReviewAnchor }[] },
  undefined
> = {
  method: "mostra/review.track",
  from: "shell",
  kind: "notification",
  params: z.looseObject({
    anchors: z
      .array(z.looseObject({ id: z.string().min(1).max(64), anchor: ReviewAnchor }))
      .max(REVIEW_TRACK_MAX)
      .readonly(),
  }),
  result: z.undefined(),
};

/** Where one tracked anchor is now. */
export interface AnchorPosition {
  /** The tracked anchor's ID: its thread's. */
  readonly id: string;
  /** Its box in the frame's viewport; absent when no layer found it on this page. */
  readonly rect?: AnchorRect;
  /** Which layer found it (RV-02's resolution order). */
  readonly layer: AnchorLayer;
}

/**
 * `mostra/review.positions`: where the tracked anchors are now, sent after a track and whenever
 * the page scrolls, resizes or changes, at most once an animation frame. The shell places its pins
 * from it; a page can move a pin but never make, hide or remove a thread, which the shell lists
 * whatever the page says (RV-04).
 */
export const mostraReviewPositions: BridgeMessage<
  { readonly positions: readonly AnchorPosition[] },
  undefined
> = {
  method: "mostra/review.positions",
  from: "artifact",
  kind: "notification",
  params: z.looseObject({
    positions: z
      .array(
        z.looseObject({
          id: z.string().min(1).max(64),
          rect: AnchorRect.exactOptional(),
          layer: AnchorLayer,
        }),
      )
      .max(REVIEW_TRACK_MAX)
      .readonly(),
  }),
  result: z.undefined(),
};

/**
 * `mostra/review.selection`: the viewer selected words on the page, or the selection ended (no
 * `rect`). The shell offers to comment on them beside the selection, in its own overlay; what the
 * page reports only places that offer, and the comment's anchor comes from `mostra/review.hitTest`
 * with `selection: true` (WP-20, after Mirza's review).
 */
export const mostraReviewSelection: BridgeMessage<{ readonly rect?: AnchorRect }, undefined> = {
  method: "mostra/review.selection",
  from: "artifact",
  kind: "notification",
  params: z.looseObject({ rect: AnchorRect.exactOptional() }),
  result: z.undefined(),
};

/**
 * `mostra/review.scroll`: the viewer scrolls while the shell's comment mode covers the page (a
 * wheel, or a finger's drag on a touch screen): the page scrolls what is under `x`, `y` by `dx`,
 * `dy` CSS pixels, the nearest scrollable element or else the document (WP-20, after Mirza's
 * review). A page that ignores it doesn't scroll in comment mode.
 */
export const mostraReviewScroll: BridgeMessage<
  { readonly x: number; readonly y: number; readonly dx: number; readonly dy: number },
  undefined
> = {
  method: "mostra/review.scroll",
  from: "shell",
  kind: "notification",
  params: z.looseObject({
    x: z.number().finite(),
    y: z.number().finite(),
    dx: z.number().finite().min(-100_000).max(100_000),
    dy: z.number().finite().min(-100_000).max(100_000),
  }),
  result: z.undefined(),
};

/** `mostra/review.scrollTo`: the viewer opened a thread; the page scrolls its anchor into view. */
export const mostraReviewScrollTo: BridgeMessage<
  { readonly anchor: ReviewAnchor },
  { readonly found: boolean }
> = {
  method: "mostra/review.scrollTo",
  from: "shell",
  kind: "request",
  params: z.looseObject({ anchor: ReviewAnchor }),
  result: z.looseObject({ found: z.boolean() }),
};

/** A review set the page shows (ROUND-3 §2). */
export interface ReviewSurface {
  /** The review set's ID, as `useChoice` names it. */
  readonly id: string;
  /** How the page lays its candidates out. */
  readonly layout: "gallery" | "focus" | "compare" | (string & {});
  /** Its candidates, in order, with their labels. */
  readonly candidates: readonly { readonly id: string; readonly label?: string }[];
  /** The candidate shown now, in focus. */
  readonly current?: string;
}

/**
 * `mostra/surfaces`: the review sets the page shows and their candidates (INTERFACES §2.3: the
 * runtime registers review surfaces with the shell), so the shell names a comment's candidate.
 */
export const mostraSurfaces: BridgeMessage<{ readonly sets: readonly ReviewSurface[] }, undefined> =
  {
    method: "mostra/surfaces",
    from: "artifact",
    kind: "notification",
    params: z.looseObject({
      sets: z
        .array(
          z.looseObject({
            id: z.string().regex(REVIEW_SET_ID_PATTERN),
            layout: z.string().min(1).max(32),
            candidates: z
              .array(
                z.looseObject({
                  id: z.string().min(1).max(256),
                  label: z.string().max(CHOICE_LABEL_MAX).exactOptional(),
                }),
              )
              .max(64)
              .readonly(),
            current: z.string().min(1).max(256).exactOptional(),
          }),
        )
        .max(64)
        .readonly(),
    }),
    result: z.undefined(),
  };

/**
 * Every message of the bridge in this release, WP-20's review messages among them; a message never
 * changes meaning once released (D32).
 */
export const BRIDGE_MESSAGES: readonly AnyBridgeMessage[] = [
  uiInitialize,
  uiInitialized,
  uiSizeChanged,
  uiOpenLink,
  mostraReady,
  mostraFields,
  mostraPage,
  mostraControlsRequest,
  mostraFlush,
  mostraVersionAvailable,
  mostraFieldFocus,
  mostraFrameSessionFailed,
  mostraFrameSessionEntered,
  uiHostContextChanged,
  mostraReviewHitTest,
  mostraReviewTrack,
  mostraReviewPositions,
  mostraReviewScrollTo,
  mostraSurfaces,
  mostraReviewSelection,
  mostraReviewScroll,
] as readonly AnyBridgeMessage[];

/** The window events arrive on (`window` itself). */
export interface BridgeReceiver {
  /** Starts delivering `message` events to `listener`. */
  addEventListener(type: "message", listener: (event: BridgeEvent) => void): void;
  /** Stops delivering them. */
  removeEventListener(type: "message", listener: (event: BridgeEvent) => void): void;
}

/** The parts of a `MessageEvent` the bridge reads. */
export interface BridgeEvent {
  /** The message. */
  readonly data: unknown;
  /** The sender's origin, as the browser reports it. */
  readonly origin: string;
  /** The sending window. */
  readonly source: unknown;
}

/** The window messages go to: the frame's `contentWindow`, or the shell (`window.parent`). */
export interface BridgePeer {
  /** Posts `message` to the window, delivered only if its origin is `targetOrigin`. */
  postMessage(message: unknown, targetOrigin: string): void;
}

/** Why the bridge dropped a message, for logs and tests. */
export type BridgeRejection =
  | "wrong-source"
  | "wrong-origin"
  | "not-json-rpc"
  | "unknown-method"
  | "wrong-direction"
  | "invalid-params"
  /**
   * The peer spent this end's time budget and filled the line of messages held for the next second
   * (MT-08): dropped before it is read.
   */
  | "over-budget";

/**
 * How much of each second a shell spends on what its frame sends, at most (MT-08, AJ-51): past it,
 * the frame's messages wait, in order, for a later second, so a page that floods the bridge slows
 * only itself and the trusted chrome stays responsive. A page's ordinary traffic (fields and
 * blockers as a person types, its controls, its readiness) takes a few milliseconds a second; a slow
 * device that spends more on it only delays it, and never loses a message the page needs read.
 */
export const BRIDGE_SHELL_BUDGET_MS = 250;

/**
 * How much handling time a shell spends on its frame's messages at once before its budget
 * ({@link BRIDGE_SHELL_BUDGET_MS} a second) applies (MT-08): a page's load, a burst, is read at
 * once even on a slow device; only a page that keeps flooding the bridge waits.
 */
export const BRIDGE_SHELL_BURST_MS = 1000;

/**
 * How many of the peer's messages wait for a later second, at most, unread; past it, the peer's
 * newest are dropped (`over-budget`). A page's ordinary traffic never waits this long: the shell
 * reads a second's worth of it in a few milliseconds; only a page that floods the bridge meets it.
 */
export const BRIDGE_HELD_MAX = 128;

/** Options for {@link connectBridge}. */
export interface BridgeOptions {
  /** This end. It accepts only messages the other side sends. */
  readonly side: BridgeSide;
  /** Where messages arrive. */
  readonly receiver: BridgeReceiver;
  /** The window this end talks to, looked up on every message (a frame's window changes on reload). */
  readonly peer: () => BridgePeer | null | undefined;
  /**
   * The peer's exact origin. Messages from any other origin are dropped. `"*"` is for a peer whose
   * origin can't be known in advance (an MCP Apps host's sandbox, MCP Apps' own
   * `PostMessageTransport`): messages are then accepted only from the `peer()` window itself,
   * whatever its origin, and sent to it with `"*"`.
   */
  readonly peerOrigin: string;
  /**
   * The message set this bridge speaks: Mostra's shell bridge ({@link BRIDGE_MESSAGES}) by
   * default, or MCP Apps' view-to-host set (`MCP_APPS_MESSAGES`, D175).
   */
  readonly messages?: readonly AnyBridgeMessage[];
  /** Answers a request from the peer; throw an {@link RpcError} to answer with an error. */
  readonly onRequest?: (message: AnyBridgeMessage, params: unknown) => unknown;
  /** Receives a notification from the peer. */
  readonly onNotification?: (message: AnyBridgeMessage, params: unknown) => void;
  /** Hears about every dropped message. */
  readonly onRejected?: (reason: BridgeRejection, event: BridgeEvent) => void;
  /**
   * The most milliseconds of each second this end spends reading and answering the peer's
   * messages (MT-08): {@link BRIDGE_SHELL_BUDGET_MS} on the shell's side by default, none on a
   * page's. Past it, the peer's messages wait, unread and in order, for a later second, up to
   * {@link BRIDGE_HELD_MAX} (past it, `over-budget`).
   */
  readonly budgetMs?: number;
  /**
   * The most handling time spent at once before `budgetMs` a second applies:
   * {@link BRIDGE_SHELL_BURST_MS} on the shell's side by default, else `budgetMs`.
   */
  readonly burstMs?: number;
  /** A monotonic clock in milliseconds, for tests; `performance.now()` by default. */
  readonly now?: () => number;
  /** Runs `run` after `ms`, returning how to cancel it, for tests; `setTimeout` by default. */
  readonly schedule?: (run: () => void, ms: number) => () => void;
}

/** One end of a connected bridge. */
export interface Bridge {
  /** Sends a request this side may send and resolves with its validated result. */
  call<P, R>(message: BridgeMessage<P, R>, params: P, options?: { timeoutMs?: number }): Promise<R>;
  /** Sends a notification this side may send. */
  notify<P>(message: BridgeMessage<P, undefined>, params: P): void;
  /** Stops listening; waiting calls reject. */
  close(): void;
}

const asMethod = <P, R>(message: BridgeMessage<P, R>): MethodDefinition<P, R> => ({
  method: message.method,
  direction: "client-to-instance",
  mutating: false,
  params: message.params,
  result: message.result,
});

/**
 * Connects one end of the bridge. Every incoming message must come from `peer()` at exactly
 * `peerOrigin`, be a JSON-RPC message, name a message the other side sends, and carry valid params.
 */
export function connectBridge(options: BridgeOptions): Bridge {
  // A shell always knows its frame's exact origin: only a page, whose host it can't know, may
  // take messages from its parent window whatever its origin.
  if (options.peerOrigin === "*" && options.side !== "artifact") {
    throw new Error('Only the artifact side of a bridge may take a peer of any origin ("*").');
  }
  const known = new Map(
    (options.messages ?? BRIDGE_MESSAGES).map((message) => [message.method, message]),
  );
  const send = (message: unknown): void => {
    const peer = options.peer();
    if (!peer) throw new Error("The bridge's peer window is gone.");
    peer.postMessage(message, options.peerOrigin);
  };
  const rpc = new RpcPeer({
    send,
    onRequest: (method, params) => {
      const message = known.get(method);
      if (!message || message.from === options.side || message.kind !== "request") {
        throw new RpcError(
          hostDiagnostic("MOSTRA_HOST_METHOD_UNKNOWN", {
            message: `The bridge has no request ${method} for this side.`,
          }),
          JSON_RPC_ERROR_CODES.methodNotFound,
        );
      }
      if (!options.onRequest) {
        throw new RpcError(
          hostDiagnostic("MOSTRA_HOST_METHOD_UNKNOWN", {
            message: `This side doesn't answer ${method}.`,
          }),
          JSON_RPC_ERROR_CODES.methodNotFound,
        );
      }
      const parsed = message.params.safeParse(params ?? {});
      if (!parsed.success) {
        throw new RpcError(
          hostDiagnostic("MOSTRA_HOST_INVALID_PARAMS", {
            message: `Invalid params for ${method}.`,
          }),
          JSON_RPC_ERROR_CODES.invalidParams,
        );
      }
      return options.onRequest(message, parsed.data);
    },
    onNotification: (method, params) => {
      const message = known.get(method);
      if (message?.kind !== "notification" || message.from === options.side) return;
      const parsed = message.params.safeParse(params ?? {});
      if (parsed.success) options.onNotification?.(message, parsed.data);
    },
  });

  /** Why an incoming message must be dropped, or `undefined` when the RPC peer may take it. */
  const screen = (event: BridgeEvent): BridgeRejection | undefined => {
    const peer = options.peer();
    if (!peer || event.source !== peer) return "wrong-source";
    if (options.peerOrigin !== "*" && event.origin !== options.peerOrigin) return "wrong-origin";
    const classified = classifyMessage(event.data);
    if (classified.kind === "invalid") return "not-json-rpc";
    if (classified.kind !== "request" && classified.kind !== "notification") return undefined;
    const message = known.get(classified.message.method);
    if (!message) return "unknown-method";
    if (message.from === options.side) return "wrong-direction";
    if (!message.params.safeParse(classified.message.params ?? {}).success) return "invalid-params";
    return undefined;
  };
  const budget =
    options.budgetMs ?? (options.side === "shell" ? BRIDGE_SHELL_BUDGET_MS : undefined);
  // The protocol package names no platform's types: a monotonic clock where the platform has one.
  const clock = (globalThis as { readonly performance?: { now(): number } }).performance;
  const now = options.now ?? (() => (clock !== undefined ? clock.now() : Date.now()));
  // The protocol package names no platform's types: the platform's timers where it has them.
  const timers = globalThis as {
    readonly setTimeout?: (run: () => void, ms: number) => unknown;
    readonly clearTimeout?: (handle: unknown) => void;
  };
  const schedule =
    options.schedule ??
    ((run: () => void, ms: number): (() => void) => {
      const pending = timers.setTimeout?.(run, ms);
      return () => timers.clearTimeout?.(pending);
    });
  // A bucket of handling time: it holds at most `burst` ms and fills at `budget` ms a second, so a
  // page's load (a burst) is read at once and only a sustained flood waits.
  const burst =
    options.burstMs ?? (options.side === "shell" ? BRIDGE_SHELL_BURST_MS : (budget ?? 0));
  let tokens = burst;
  let filled = Number.NEGATIVE_INFINITY;
  /** The peer's messages waiting for a later second, oldest first. */
  const held: BridgeEvent[] = [];
  let cancelDrain: (() => void) | undefined;
  /** Whether this second's budget has room, starting a new second when one has passed. */
  const room = (at: number): boolean => {
    if (budget === undefined) return true;
    tokens =
      filled === Number.NEGATIVE_INFINITY
        ? burst
        : Math.min(burst, tokens + ((at - filled) * budget) / 1000);
    filled = at;
    return tokens > 0;
  };
  const handle = (event: BridgeEvent): void => {
    const rejection = screen(event);
    if (rejection !== undefined) {
      options.onRejected?.(rejection, event);
      // A request from the right window still gets its error answer from the RPC peer.
      const answerable =
        rejection !== "wrong-source" &&
        rejection !== "wrong-origin" &&
        rejection !== "not-json-rpc" &&
        classifyMessage(event.data).kind === "request";
      if (!answerable) return;
    }
    rpc.receive(event.data);
  };
  /** Reads one of the peer's messages, its time spent from the second's budget. */
  const timed = (event: BridgeEvent): void => {
    const started = now();
    try {
      handle(event);
    } finally {
      tokens -= now() - started;
    }
  };
  /** Reads what waits while the budget has room; then waits for the next second. */
  const drain = (): void => {
    cancelDrain = undefined;
    while (held.length > 0) {
      const at = now();
      if (!room(at)) {
        // Until the bucket holds a millisecond again.
        cancelDrain = schedule(
          drain,
          Math.max(1, Math.ceil(((1 - tokens) * 1000) / (budget ?? 1))),
        );
        return;
      }
      const next = held.shift() as BridgeEvent;
      // A message of a window that is no longer the peer (the frame reloaded) is dropped.
      if (next.source !== options.peer()) {
        options.onRejected?.("wrong-source", next);
        continue;
      }
      try {
        timed(next);
      } catch (error) {
        // One message's handler failing stops neither the line nor the messages behind it; the
        // error is still thrown, on its own, as a listener's would be.
        schedule(() => {
          throw error;
        }, 0);
      }
    }
  };
  const listener = (event: BridgeEvent): void => {
    if (budget === undefined) {
      handle(event);
      return;
    }
    // Only the peer's own messages count: anyone else's are dropped at once, as before.
    const peer = options.peer();
    if (!peer || event.source !== peer) {
      options.onRejected?.("wrong-source", event);
      return;
    }
    if (held.length === 0 && room(now())) {
      timed(event);
      return;
    }
    // It waits behind what already waits, so the peer's messages are read in the order sent. A
    // waiting message isn't looked at until it is read: a browser builds a message's data only when
    // it is first read, and under a flood this runs for every message the budget holds back.
    if (held.length >= BRIDGE_HELD_MAX) {
      options.onRejected?.("over-budget", event);
      return;
    }
    held.push(event);
    if (cancelDrain === undefined) drain();
  };
  options.receiver.addEventListener("message", listener);

  const sendable = (message: AnyBridgeMessage): void => {
    if (message.from !== options.side) {
      throw new Error(`The ${options.side} doesn't send ${message.method}.`);
    }
  };
  return {
    call(message, params, callOptions) {
      sendable(message as AnyBridgeMessage);
      return rpc.call(asMethod(message), params, callOptions ?? {});
    },
    notify(message, params) {
      sendable(message as AnyBridgeMessage);
      const parsed = message.params.parse(params);
      rpc.notify(message.method, parsed as Readonly<Record<string, unknown>>);
    },
    close() {
      options.receiver.removeEventListener("message", listener);
      cancelDrain?.();
      cancelDrain = undefined;
      held.length = 0;
      rpc.close();
    },
  };
}
