/**
 * The page around one view (WP-07): the rail with the artifact's label, save state and the trusted
 * zone (Submit, Choose), the version banner with "Always follow", the frame, the submission
 * receipt and the "Not carried over" panel. Everything here is shell DOM on the shell's origin:
 * the frame can ask for a label or a Choose over the bridge, never render, reach or click one
 * (D06, SH-01, SH-02).
 */
import {
  type AnchorPosition,
  type AnchorRect,
  type AnyBridgeMessage,
  type Bridge,
  type ControlRequest,
  connectBridge,
  type FieldsParams,
  type FlushResult,
  type FrameTicket,
  MCP_APPS_PROTOCOL_VERSION,
  mostraControlsRequest,
  mostraFieldFocus,
  mostraFields,
  mostraFlush,
  mostraFrameSessionEntered,
  mostraFrameSessionFailed,
  mostraPage,
  mostraReady,
  mostraReviewPositions,
  mostraReviewSelection,
  mostraSurfaces,
  mostraVersionAvailable,
  type OrphanedField,
  type ReviewSurface,
  type SubmitBlocker,
  type UiInitializeResult,
  uiHostContextChanged,
  uiInitialize,
  uiInitialized,
  uiOpenLink,
  type ViewContext,
} from "@mostra/protocol";
import {
  type ReactElement,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  carryOver,
  choose,
  frameTicket,
  reportPerformance,
  ShellError,
  type ShellSession,
  setFollow,
  signOutViewer,
  submit,
} from "./api.ts";
import { currentAppearance, onAppearance } from "./appearance.ts";
import { bootMark } from "./boot-marks.ts";
import {
  AppearanceButton,
  type DeliveryLine,
  FoldButton,
  FromPage,
  HostedFooter,
  Interstitial,
  PageLoading,
  PausedNotice,
  SenderLine,
  StatusIndicator,
  type StatusKind,
  ViewerChip,
} from "./chrome.tsx";
import { frameEntries } from "./entries.ts";
import { holdFocus } from "./focus.ts";
import {
  hosted,
  interstitialPassed,
  keepSignOut,
  markSignedOut,
  passInterstitial,
  routeBrowserKey,
  sessionUnstored,
} from "./hosted.ts";
import { MostraMark } from "./icons.tsx";
import { openLink } from "./links.ts";
import type { ShellTarget } from "./location.ts";
import {
  ARM_MS,
  applyControlRequests,
  BLOCKERS_LISTED,
  blockers as blockersOf,
  choiceOf,
  type FrameKind,
  initialState,
  showsChoose,
  showsSubmit,
  submissionStanding,
  submitRevision,
  type ViewState,
  withControlRequest,
  withEvents,
  withSnapshot,
  withSubmission,
} from "./model.ts";
import { CommentButton, ReviewLayer, ReviewPanel, useReview } from "./review.tsx";
import { openStream, readSnapshot } from "./stream.ts";
import {
  BANNER_WORDS,
  BLOCKER_WORDS,
  CONTROL_WORDS,
  DELIVERY_WORDS,
  DEV_WORDS,
  FRAME_WORDS,
  HOSTED_WORDS,
  JOURNAL_WORDS,
  LOADING_WORDS,
  ORPHAN_WORDS,
  SERVER_WORDS,
  STATUS_WORDS,
  submitProblem,
} from "./words.ts";

/** Marks `<html>` for people's tools and Mostra's tests (see `shell.tsx`). */
export function mark(state: string, attributes: Record<string, string> = {}): void {
  const root = document.documentElement;
  if (state !== "" && root.dataset["shell"] !== state) bootMark(state);
  if (state !== "") root.dataset["shell"] = state;
  for (const [key, value] of Object.entries(attributes)) root.dataset[key] = value;
}

/** How long the shell waits for the frame to save before a submit or a switch. */
const FLUSH_TIMEOUT_MS = 10_000;
/** How soon after a draft change the "Not carried over" list is read again. */
const ORPHANS_REFRESH_MS = 150;

/** How long the shell waits for its own stream to see the frame's last save. */
const CATCH_UP_MS = 5_000;

/** How many times a page whose frame came up without a layout enters it again (#152). */
const REPAINT_LIMIT = 2;

/** How long after a page greets the shell its loading sign may stay without the page's ready (#289). */
const OPENING_MAX_MS = 15_000;

/** How many times within {@link REENTRY_WINDOW_MS} the frame is loaded again at its version. */
const REENTRY_LIMIT = 3;
const REENTRY_WINDOW_MS = 10_000;

/**
 * How long a frame that loaded has to greet the shell (`ui/initialize`) before it is loaded again
 * (D157 item 1): a frame whose load failed (Chromium's `ERR_NO_BUFFER_SPACE` on Windows, #66)
 * shows the browser's error page, which loads and never greets. A page greets within moments of
 * loading; one still retrying its own handshake has nothing yet to lose by loading again.
 */
const GREETING_MS = 6_000;
/**
 * How long a frame that hasn't loaded has to greet the shell: a page greets before it finishes
 * loading (its scripts run before its images and other subresources), while a load that failed
 * may never fire `load` (Firefox's and WebKit's error pages) and a request that never answered
 * never does.
 */
const LOAD_MS = 12_000;
/**
 * How long a worker-mode frame's bootstrap page (D70) has to enter before the frame is loaded
 * again: it exchanges its ticket, installs the service worker (whose activation it bounds at
 * 20 s) and says so (`mostra/frameSession.entered`), after which the page's own wait starts.
 */
const BOOTSTRAP_MS = 25_000;
/**
 * How many times a frame that never greeted is loaded again before the viewer is told; `verify`
 * (D138) loads it again once, which covers a connection that failed (two in a row are
 * vanishingly rare), so a page that never greets (an artifact that throws as it loads) is
 * reported soon, as it was before (the second GPT review of MT-02b).
 */
const RELOAD_LIMIT = 3;
const VERIFY_RELOAD_LIMIT = 1;
/** The pause before the first reload, doubled for each after it. */
const RELOAD_BACKOFF_MS = 1_000;
/** How long one reload waits for its ticket: one that never answers counts as a failed attempt. */
const RELOAD_TICKET_MS = 10_000;

const FRAME_ALLOW = [
  "accelerometer",
  "autoplay",
  "camera",
  "clipboard-read",
  "clipboard-write",
  "display-capture",
  "encrypted-media",
  "fullscreen",
  "geolocation",
  "gyroscope",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "picture-in-picture",
  "screen-wake-lock",
  "xr-spatial-tracking",
].join("; ");

/**
 * What a hosted shell delegates to its frame (MT-08): no feature a person grants. Browsers key a
 * framed page's grants on the top-level origin, and every tenant's page shows under the same
 * hosted shell, so a camera, location or clipboard grant given to one tenant would reach the next
 * one with no prompt; and fullscreen would let a page cover the trusted chrome. Tenant isolation,
 * not a limit on what a page may do: on a person's own machine the frame keeps them all (D05).
 * File inputs need no feature, and keep working.
 */
const HOSTED_FRAME_ALLOW = [
  "autoplay",
  "clipboard-write",
  "encrypted-media",
  "picture-in-picture",
  "screen-wake-lock",
].join("; ");

/**
 * The frame's sandbox (D98 item 7): everything a page can do except navigating the viewer's tab,
 * which would let artifact code replace this trusted page with a look-alike. The shell sends
 * `Cross-Origin-Opener-Policy: same-origin`, so the frame's popups have no opener (VERIFIED_FACTS,
 * WP-05). `ui/open-link` opens a tab through the shell.
 */
const FRAME_SANDBOX_TOKENS = [
  "allow-scripts",
  "allow-same-origin",
  "allow-forms",
  "allow-modals",
  "allow-popups",
  "allow-popups-to-escape-sandbox",
  "allow-downloads",
  "allow-pointer-lock",
  "allow-presentation",
  "allow-orientation-lock",
  "allow-storage-access-by-user-activation",
  "allow-top-navigation-to-custom-protocols",
];

/**
 * The tokens a hosted shell withholds besides (MT-08): a popup keeps the frame's sandbox, so it
 * can't become a page of the content domain without the trusted chrome, and no custom protocol
 * (an app's handler, Android's `intent:`) can take the viewer's tab away from it.
 */
const HOSTED_WITHHELD = new Set([
  "allow-popups-to-escape-sandbox",
  "allow-top-navigation-to-custom-protocols",
]);

/** The tokens this browser knows (WebKit logs every unknown one as an error). */
function frameSandbox(): string {
  const probe = document.createElement("iframe").sandbox;
  return FRAME_SANDBOX_TOKENS.filter(
    (token) => probe.supports(token) && !(hosted() && HOSTED_WITHHELD.has(token)),
  ).join(" ");
}

function hostContext(ticket: FrameTicket): UiInitializeResult["hostContext"] {
  return {
    // The shell's own light or dark, the person's choice or the device's (D181 item 5).
    theme: currentAppearance(),
    ...(ticket.hostStyles ? { styles: { variables: ticket.hostStyles.variables } } : {}),
    displayMode: "fullscreen",
    availableDisplayModes: ["fullscreen"],
    locale: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    platform: "web",
  };
}

/** The view context the frame gets in `ui/initialize`'s result (D104, D108). */
function viewContext(ticket: FrameTicket): ViewContext {
  return {
    artifactId: ticket.artifactId,
    viewId: ticket.viewId,
    version: ticket.version,
    latest: ticket.latest,
    policy: ticket.policy,
    submitChannels: ticket.submitChannels,
    controls: ticket.controls,
    target: ticket.target,
  };
}

/** What the frame tells the shell. */
interface FrameHandlers {
  onFields(params: FieldsParams): void;
  onControl(request: ControlRequest): boolean;
  onPage(path: string): void;
  /**
   * The page said it is ready (`mostra/ready`), with the errors it raised by then and whether its
   * document has a layout (`painted`; #152). Its review agent listens from now on, so the overlay
   * tracks its anchors only then (WP-20).
   */
  onReady(errors: number, painted: boolean): void;
  /** Where the page says the tracked comment anchors are (WP-20). */
  onPositions(positions: readonly AnchorPosition[]): void;
  /** The review sets the page shows (WP-20). */
  onSurfaces(sets: readonly ReviewSurface[]): void;
  /** Where the words the viewer selected on the page are, or that the selection ended. */
  onSelection(rect: AnchorRect | undefined): void;
  /** The frame loaded another version than its view's (D98 item 5). */
  onWrongVersion(): void;
  /** A frame greeted the shell (`ui/initialize`), whatever its version: called at once. */
  onGreeted(): void;
  /**
   * The page introduced itself: `runtime` when its client runtime speaks WP-07's messages (it
   * names its version), `legacy` for a version built before them.
   */
  onInitialized(kind: "runtime" | "legacy"): void;
  /** Worker mode's bootstrap page couldn't start the frame's session (D70). */
  onFrameSessionFailed(failure: { readonly reason: string; readonly message: string }): void;
  /** Worker mode's bootstrap page has its session and is loading the version (D70). */
  onFrameSessionEntered(): void;
}

/**
 * A ref that always holds the latest `value`, for callbacks and effects that must read it without
 * re-subscribing. It is written after each render commits, never during render.
 */
function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

/** The frame and its bridge. */
function Frame(props: {
  readonly title: string;
  readonly ticket: FrameTicket;
  readonly handlers: FrameHandlers;
  readonly onBridge: (bridge: Bridge | undefined) => void;
  /** Whether the frame this one replaces had the focus: the viewer keeps working in it. */
  readonly focus: boolean;
  /** The frame's document loaded: the page, or the browser's own error page. */
  readonly onLoaded: () => void;
}): ReactElement {
  const frameElement = useRef<HTMLIFrameElement>(null);
  const handlersRef = useLatest(props.handlers);
  const { ticket, onBridge } = props;
  useEffect(() => {
    let rejections = 0;
    let openedLinks = 0;
    mark("framed", { shellVersion: String(ticket.version.number) });
    const bridge: Bridge = connectBridge({
      side: "shell",
      receiver: window,
      peer: () => frameElement.current?.contentWindow,
      peerOrigin: ticket.artifactOrigin,
      onRequest: (message: AnyBridgeMessage, params) => {
        if (message === uiInitialize) {
          // A frame that loaded another version than this view's (another tab moved the frame
          // session on) is answered as usual, and loaded again at this view's version.
          const loaded = (params as { mostra?: { versionId?: string } }).mostra?.versionId;
          // At once, not in a microtask or a render: a ticket asked for before this greeting
          // must never replace the frame (the second GPT review of MT-02b, finding 2).
          bootMark("greeted");
          handlersRef.current.onGreeted();
          if (loaded !== undefined && loaded !== ticket.version.id) {
            queueMicrotask(() => handlersRef.current.onWrongVersion());
          } else {
            queueMicrotask(() =>
              handlersRef.current.onInitialized(loaded !== undefined ? "runtime" : "legacy"),
            );
          }
          const result: UiInitializeResult = {
            protocolVersion: MCP_APPS_PROTOCOL_VERSION,
            hostInfo: { name: "mostra-shell", version: "0" },
            hostCapabilities: { openLinks: {} },
            hostContext: hostContext(ticket),
            mostra: viewContext(ticket),
          };
          return result;
        }
        if (message === uiOpenLink) {
          const result = openLink((params as { url: string }).url, (url, target, features) =>
            window.open(url, target, features),
          );
          if (!result.isError) {
            openedLinks += 1;
            mark("", { openedLinks: String(openedLinks) });
          }
          return result;
        }
        if (message === mostraControlsRequest) {
          return { shown: handlersRef.current.onControl(params as ControlRequest) };
        }
        return undefined;
      },
      onNotification: (message, params) => {
        if (message === uiInitialized) mark("initialized");
        if (message === mostraReady) {
          // The page marks the shell ready itself (`onReady`), once it has a layout (#152).
          const ready = params as { errors?: unknown; painted?: unknown };
          handlersRef.current.onReady(
            Math.max(0, Math.min(10_000, Number(ready.errors) || 0)),
            ready.painted !== false,
          );
        }
        if (message === mostraFields) handlersRef.current.onFields(params as FieldsParams);
        if (message === mostraPage) handlersRef.current.onPage((params as { path: string }).path);
        if (message === mostraFrameSessionFailed) {
          handlersRef.current.onFrameSessionFailed(params as { reason: string; message: string });
        }
        if (message === mostraFrameSessionEntered) handlersRef.current.onFrameSessionEntered();
        if (message === mostraReviewPositions) {
          handlersRef.current.onPositions((params as { positions: AnchorPosition[] }).positions);
        }
        if (message === mostraReviewSelection) {
          handlersRef.current.onSelection((params as { rect?: AnchorRect }).rect);
        }
        if (message === mostraSurfaces) {
          handlersRef.current.onSurfaces((params as { sets: ReviewSurface[] }).sets);
        }
      },
      onRejected: () => {
        rejections += 1;
        mark("", { bridgeRejections: String(rejections) });
      },
    });
    onBridge(bridge);
    // The shell's light or dark reaches the page as a host's theme does (D181 item 5).
    const stopAppearance = onAppearance((theme) => bridge.notify(uiHostContextChanged, { theme }));
    return () => {
      stopAppearance();
      onBridge(undefined);
      bridge.close();
    };
  }, [ticket, onBridge, handlersRef]);
  return (
    <iframe
      ref={frameElement}
      className="mostra-frame"
      data-mostra-view={ticket.viewId}
      src={ticket.src}
      title={props.title}
      onLoad={(event) => {
        if (props.focus) event.currentTarget.focus();
        props.onLoaded();
      }}
      allow={hosted() ? HOSTED_FRAME_ALLOW : FRAME_ALLOW}
      sandbox={frameSandbox()}
    />
  );
}

/**
 * Whether the artifact's frame has the focus. A frame replaced while it had it gives the focus to
 * its successor once that loads; otherwise the focus would fall to the shell's page, where Firefox
 * keeps sending keys until the viewer clicks twice.
 */
function frameHasFocus(): boolean {
  const active = document.activeElement;
  return active instanceof HTMLIFrameElement && active.classList.contains("mostra-frame");
}

/** Copies a value as text. */
function copyText(value: unknown): Promise<void> {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return navigator.clipboard.writeText(text);
}

/** The "Not carried over" panel (D42): read-only, copyable, never dropped. */
function Orphans(props: { readonly orphans: readonly OrphanedField[] }): ReactElement | null {
  // Open when it appears, so the viewer sees what didn't carry over; they may fold it away.
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState<string | undefined>();
  if (props.orphans.length === 0) return null;
  return (
    <aside className="mostra-orphans" data-mostra-orphans={String(props.orphans.length)}>
      <button type="button" className="mostra-link" onClick={() => setOpen(!open)}>
        {open ? ORPHAN_WORDS.hide : ORPHAN_WORDS.show(props.orphans.length)}
      </button>
      {open && (
        <section aria-label={ORPHAN_WORDS.title}>
          <h2>{ORPHAN_WORDS.title}</h2>
          <p>{ORPHAN_WORDS.intro}</p>
          <ul>
            {props.orphans.map((orphan) => (
              <li key={orphan.id} data-mostra-orphan={orphan.id}>
                <div className="mostra-orphan-label">{orphan.label ?? orphan.id}</div>
                <pre className="mostra-orphan-value">
                  {typeof orphan.value === "string"
                    ? orphan.value
                    : JSON.stringify(orphan.value, null, 2)}
                </pre>
                <div className="mostra-orphan-meta">
                  <span>{ORPHAN_WORDS.from(orphan.fromVersion)}</span>
                  <button
                    type="button"
                    className="mostra-link"
                    onClick={() => void copyText(orphan.value).then(() => setCopied(orphan.id))}
                  >
                    {copied === orphan.id ? ORPHAN_WORDS.copied : ORPHAN_WORDS.copy}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

/** The page around one view. */
export function ViewerPage(props: {
  readonly target: ShellTarget;
  readonly session: ShellSession;
  readonly ticket: FrameTicket;
}): ReactElement {
  const { target, session } = props;
  const [ticket, setTicket] = useState(props.ticket);
  const chrome = ticket.hosted;
  const [passed, setPassed] = useState(() => interstitialPassed(target.routeId));
  // The person may fold the chrome away; every page opens unfolded (D171 item 7).
  const [folded, setFolded] = useState(false);
  const fold = (next: boolean): void => {
    setFolded(next);
    // The button that undoes it takes the focus, so a keyboard never loses its place.
    requestAnimationFrame(() =>
      document.getElementById(next ? "mostra-unfold" : "mostra-fold")?.focus(),
    );
  };
  const [interstitialAt] = useState(() => Date.now());
  const [focusFrame, setFocusFrame] = useState(false);
  const [state, setState] = useState<ViewState>(() => initialState(props.ticket));
  const [follow, setFollowing] = useState(props.ticket.follow);
  const [later, setLater] = useState<number | undefined>();
  const [newOrphans, setNewOrphans] = useState<number | undefined>();
  const [orphans, setOrphans] = useState<readonly OrphanedField[]>([]);
  const [busy, setBusy] = useState<"submit" | "choose" | "switch" | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [blocked, setBlocked] = useState<readonly SubmitBlocker[]>([]);
  const [confirming, setConfirming] = useState(false);
  const confirmDialog = useRef<HTMLDivElement>(null);
  // The confirmation keeps the keyboard, and the page's frames hide behind it (MT-08, AJ-49).
  useEffect(() => {
    const element = confirmDialog.current;
    if (!confirming || element === null) return;
    element.querySelector<HTMLElement>("[data-mostra-confirm-submit]")?.focus();
    return holdFocus(element, { hideFrames: true });
  }, [confirming]);
  // What the frame's page is: still loading, a client runtime that saves and answers `mostra/flush`,
  // or a version built before WP-07, which saves on its own and answers nothing.
  const [frameKind, setFrameKind] = useState<FrameKind>("loading");
  /** The frame's worker-mode session couldn't start in this browser (D70): no reload helps. */
  const [sessionFailed, setSessionFailed] = useState(false);
  const frameKindRef = useLatest(frameKind);
  const bridge = useRef<Bridge | undefined>(undefined);
  const reentries = useRef<number[]>([]);
  // Whether the current frame's document loaded, and how many times in a row a frame was loaded
  // again because it never greeted the shell (D157 item 1).
  const [frameLoaded, setFrameLoaded] = useState(false);
  const reloads = useRef(0);
  // Bumped after each attempt to load the frame again, so the wait for its greeting starts over,
  // also when the attempt couldn't get a ticket (the daemon restarting).
  const [reloadAttempts, setReloadAttempts] = useState(0);
  // Every entry of the frame (the recovery, D115's re-entry, a switch) and every greeting goes
  // through one owner, so a ticket asked for before something happened to the frame is dropped.
  const [entries] = useState(frameEntries);
  useEffect(() => () => entries.cancel(), [entries]);
  const reloadLimit = ticket.target === "verify" ? VERIFY_RELOAD_LIMIT : RELOAD_LIMIT;
  // The trusted controls take clicks only once armed (Claude review finding 6): ARM_MS after
  // they appear or change, and after this page is shown (a popup of the shell opened under a
  // second click, a tab brought forward).
  const pointerInZone = useRef(false);
  const heldRequests = useRef<ControlRequest[]>([]);
  const [shownAt, setShownAt] = useState(() => Date.now());
  const [armedFor, setArmedFor] = useState<number | undefined>();
  const latestStateRef = useLatest(state);
  /** How many times a frame without a layout was entered again (#152). */
  const repaints = useRef(0);
  /** Whether this page sent its one performance report (#167). */
  const performanceSent = useRef(false);

  const onBridge = useCallback((next: Bridge | undefined) => {
    bridge.current = next;
  }, []);
  const bridgeOf = useCallback(() => bridge.current, []);
  const refreshReview = useRef<() => Promise<void>>(async () => undefined);
  // A worker-mode frame first loads its bootstrap page (D70), whose load isn't the page's: the
  // page's wait starts once the bootstrap says it entered.
  const [bootstrapping, setBootstrapping] = useState(ticket.mode === "worker");
  const bootstrappingRef = useLatest(bootstrapping);
  const onFrameLoaded = useCallback(() => {
    if (!bootstrappingRef.current) setFrameLoaded(true);
  }, [bootstrappingRef]);

  // A new view (the first, or after a switch) starts from its own state: reset while rendering,
  // as React advises for state that follows a prop, so no render shows the old view's state.
  const [stateView, setStateView] = useState(ticket.viewId);
  if (stateView !== ticket.viewId) {
    setSessionFailed(false);
    setStateView(ticket.viewId);
    setState(initialState(ticket));
    setBlocked([]);
    setProblem(undefined);
    setFrameKind("loading");
    setFrameLoaded(false);
    setBootstrapping(ticket.mode === "worker");
  }

  // A frame that loaded and never greeted the shell, or never loaded, is entered again with a new
  // ticket for this view's version, a few times with a growing pause, then the viewer is told
  // (D157 item 1). A frame that never greeted never ran its client runtime, so nothing the viewer
  // typed is in it. A frame that greets resets the count. An attempt that couldn't get a ticket in
  // time keeps the frame there is, whose page keeps trying on its own, and counts as an attempt.
  // A ticket is used only while this wait still stands and nothing happened to the frame since it
  // was asked for (`entries`): a frame that greeted, or loaded, or another entry, ends it (the GPT
  // reviews of MT-02b), so a page that works is never replaced.
  useEffect(() => {
    if (frameKind !== "loading") {
      reloads.current = 0;
      return;
    }
    // A browser that can't run the frame's service worker fails the same way again (D70).
    if (sessionFailed) return;
    let pause: ReturnType<typeof setTimeout> | undefined;
    const asking = new AbortController();
    let standing = true;
    const wait = setTimeout(
      () => {
        if (reloads.current >= reloadLimit) {
          mark("", { frameReloads: "gave-up" });
          setProblem(FRAME_WORDS.unreachable);
          return;
        }
        const attempt = reloads.current;
        reloads.current += 1;
        mark("", { frameReloads: String(reloads.current) });
        pause = setTimeout(
          () => {
            const deadline = setTimeout(() => asking.abort(), RELOAD_TICKET_MS);
            void entries
              .enter((dropped) => {
                dropped.addEventListener("abort", () => asking.abort(), { once: true });
                return frameTicket(
                  target.apiBase,
                  session.csrf,
                  ticket.version.number,
                  asking.signal,
                );
              })
              .then((next) => {
                if (!standing || next === undefined) return;
                setFocusFrame(frameHasFocus());
                setTicket(next);
              })
              .catch(() => {
                if (standing) setReloadAttempts((count) => count + 1);
              })
              .finally(() => clearTimeout(deadline));
          },
          RELOAD_BACKOFF_MS * 2 ** attempt,
        );
      },
      frameLoaded ? GREETING_MS : bootstrapping ? BOOTSTRAP_MS : LOAD_MS,
    );
    return () => {
      standing = false;
      clearTimeout(wait);
      if (pause !== undefined) clearTimeout(pause);
      asking.abort();
    };
  }, [
    ticket,
    frameLoaded,
    bootstrapping,
    frameKind,
    sessionFailed,
    reloadAttempts,
    reloadLimit,
    entries,
    target.apiBase,
    session.csrf,
  ]);

  // Its stream and orphans.
  useEffect(() => {
    mark("", { shellVersion: String(ticket.version.number), shellView: ticket.viewId });
    const close = openStream(target.apiBase, ticket.viewId, {
      onSnapshot: (snapshot) => setState((current) => withSnapshot(current, snapshot)),
      onEvents: (events) => {
        setState((current) => withEvents(current, events));
        // A comment someone made or changed that this page may see (WP-20).
        // A submission may close the draft, and its comments with it.
        if (
          events.some(
            (event) => event.type.startsWith("review.") || event.type === "submission.created",
          )
        ) {
          void refreshReview.current();
        }
        // Another tab's submission: the receipt reads it whole.
        if (events.some((event) => event.type === "submission.created")) {
          void readSnapshot(target.apiBase, ticket.viewId).then((snapshot) => {
            if (snapshot) setState((current) => withSnapshot(current, snapshot));
          });
        }
      },
      onStatus: (status) => {
        setState((current) => ({ ...current, online: status === "live" }));
        if (status === "revoked") setProblem(submitProblem("MOSTRA_HYGIENE_TOKEN_REVOKED"));
      },
    });
    return close;
  }, [ticket, target.apiBase]);

  // The answers this view's version doesn't carry, read again whenever the draft changes: another
  // tab of an older version may write one, and the panel shows what a submission would deliver
  // (D109, GPT review finding 15).
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      void carryOver(target.apiBase, ticket.version.number)
        .then((carry) => {
          if (current) setOrphans(carry.orphans);
        })
        .catch(() => undefined);
    }, ORPHANS_REFRESH_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [ticket, target.apiBase, state.revision]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset["shellLatest"] = String(state.latest.number);
    root.dataset["shellSave"] = state.save;
  }, [state.latest.number, state.save]);

  useEffect(() => {
    const shown = (): void => {
      if (document.visibilityState === "visible") setShownAt(Date.now());
    };
    // Shown, not focused: the click that focuses the window must still count.
    document.addEventListener("visibilitychange", shown);
    return () => document.removeEventListener("visibilitychange", shown);
  }, []);
  const armUntil = Math.max(state.controlsChangedAt, shownAt) + ARM_MS;
  const armed = armedFor === armUntil;
  useEffect(() => {
    const timer = setTimeout(() => setArmedFor(armUntil), Math.max(0, armUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [armUntil]);
  const armedRef = useLatest(armed);
  const releaseHeld = (): void => {
    pointerInZone.current = false;
    const held = heldRequests.current.splice(0);
    if (held.length === 0) return;
    const now = Date.now();
    // Applied to the newest state, never to a copy an event may have overtaken.
    setState((current) => applyControlRequests(current, held, now));
  };

  /** Asks the frame to save everything; `undefined` when it doesn't answer. */
  const flushFrame = async (reason: "submit" | "switch"): Promise<FlushResult | undefined> => {
    const current = bridge.current;
    if (!current) return undefined;
    try {
      return await current.call(mostraFlush, { reason }, { timeoutMs: FLUSH_TIMEOUT_MS });
    } catch {
      return undefined;
    }
  };

  /** Waits until the shell's own stream reached `revision` of the draft. */
  const caughtUp = async (revision: number): Promise<void> => {
    const until = Date.now() + CATCH_UP_MS;
    while (latestStateRef.current.revision < revision && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };

  // Answers a newer version would leave behind that this view carries (D42).
  const shownOrphansRef = useLatest<ReadonlySet<string>>(
    new Set(orphans.map((orphan) => orphan.id)),
  );
  const countNewOrphans = useCallback(
    async (latest: number): Promise<number> => {
      const carry = await carryOver(target.apiBase, latest);
      return carry.orphans.filter((orphan) => !shownOrphansRef.current.has(orphan.id)).length;
    },
    [target.apiBase, shownOrphansRef],
  );

  const switchVersion = useCallback(
    async (options: { readonly follow?: boolean } = {}): Promise<void> => {
      setBusy("switch");
      mark("", { shellSwitch: options.follow ? "following" : "switching" });
      try {
        // The version the banner described: a newer one published meanwhile gets a banner of its
        // own, with its own count, never a switch the viewer didn't see (Claude review finding 13).
        const latest = latestStateRef.current.latest.number;
        const flushed = await flushFrame("switch");
        if (options.follow) {
          // Following switches by itself only when nothing would be lost from view: checked again
          // after the frame saved everything, since an answer may have changed since the count
          // (LL-03, D63). Otherwise the banner stays, with the count, for the viewer to decide.
          const count = await countNewOrphans(latest);
          if (flushed?.unsaved === true || count > 0) {
            mark("", { shellSwitch: flushed?.unsaved === true ? "held-unsaved" : "held-orphans" });
            setNewOrphans(count);
            return;
          }
        }
        const next = await entries.enter((signal) =>
          frameTicket(target.apiBase, session.csrf, latest, signal),
        );
        // A frame that greeted meanwhile, or an entry asked for after this one, wins.
        if (next === undefined) return;
        mark("", { shellSwitch: `to-${String(next.version.number)}` });
        // A switch the viewer chose gets the whole recovery budget again (the second GPT review of
        // MT-02b, finding 5); the recovery's own entries keep counting.
        reloads.current = 0;
        setFocusFrame(frameHasFocus());
        setTicket(next);
        setLater(undefined);
        setNewOrphans(undefined);
      } catch (error) {
        mark("", { shellSwitch: "failed" });
        setProblem(submitProblem(error instanceof ShellError ? error.code : "NETWORK"));
      } finally {
        setBusy(undefined);
      }
    },
    [target.apiBase, session.csrf, countNewOrphans, latestStateRef, entries],
  );

  // A newer version: its orphan count for the banner, the frame's notice, and following (D63).
  // The count is of answers the newer version would leave behind that this one carries: those
  // already not carried over stay in the panel either way (D42). It is counted again whenever the
  // draft changes, so an answer given after the banner appeared counts too.
  const newer = !ticket.pinned && state.latest.number > ticket.version.number;
  // A following viewer moves on by itself once the count says nothing would be left behind and
  // nothing is unsaved (LL-03); the count runs again when either changes, or a switch ends.
  const busyRef = useLatest(busy);
  useEffect(() => {
    if (!newer) return;
    let active = true;
    void countNewOrphans(state.latest.number)
      .then((count) => {
        if (!active) return;
        setNewOrphans(count);
        bridge.current?.notify(mostraVersionAvailable, {
          versionId: state.latest.id,
          version: state.latest.number,
          orphans: count,
        });
        if (follow && count === 0 && !state.unsaved && busyRef.current === undefined) {
          void switchVersion({ follow: true });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [
    newer,
    state.latest.id,
    state.latest.number,
    state.revision,
    state.unsaved,
    orphans,
    follow,
    busy,
    countNewOrphans,
    switchVersion,
    busyRef,
  ]);

  const heldBy: "unsaved" | "orphans" | undefined =
    !newer || !follow || newOrphans === undefined
      ? undefined
      : state.unsaved
        ? "unsaved"
        : newOrphans > 0
          ? "orphans"
          : undefined;

  const toggleFollow = (): void => {
    const next = !follow;
    setFollowing(next);
    void setFollow(target.apiBase, session.csrf, next).catch(() => setFollowing(!next));
  };

  // The review overlay (WP-20): its threads, pins and panel, for a link that may review.
  const reviews = session.scopes.includes("review") && ticket.target !== "verify";
  const [surfaces, setSurfaces] = useState<readonly ReviewSurface[]>([]);
  // The view whose page reported `mostra/ready`: a new view waits for its own.
  const [pageReady, setPageReady] = useState<string | undefined>();
  // A page that greeted the shell and still hasn't said it rendered after this long (one that
  // threw while mounting) shows what it has: the loading sign never covers a page for good.
  const [openedLongView, setOpenedLongView] = useState<string | undefined>();
  const openedLong = openedLongView === ticket.viewId;
  useEffect(() => {
    if (frameKind !== "runtime") return;
    const view = ticket.viewId;
    const timer = setTimeout(() => setOpenedLongView(view), OPENING_MAX_MS);
    return () => clearTimeout(timer);
  }, [frameKind, ticket.viewId]);
  const review = useReview({
    apiBase: target.apiBase,
    csrf: session.csrf,
    viewId: ticket.viewId,
    page: state.page,
    bridge: bridgeOf,
    agent: frameKind === "runtime" && pageReady === ticket.viewId,
    enabled: reviews,
  });
  useLayoutEffect(() => {
    refreshReview.current = review.refresh;
  });
  const candidateLabels = new Map(
    surfaces.flatMap((set) =>
      set.candidates.map((candidate) => [
        `${set.id}/${candidate.id}`,
        candidate.label ?? candidate.id,
      ]),
    ),
  );

  const handlers: FrameHandlers = {
    onFields: (params) =>
      setState((current) => ({
        ...current,
        fields: params.fields,
        save: params.save,
        unsaved: params.unsaved,
        memoryOnly: params.journal === "memory",
      })),
    onControl: (request) => {
      const now = Date.now();
      // While the pointer is over the trusted controls, what they say and do holds still: a
      // change waits until it leaves (Claude review finding 6). Either way the request is applied
      // to the newest state: building it from `latestStateRef`, which follows renders, lost an
      // event that arrived just before (the draft's revision, a delivery state).
      if (pointerInZone.current) heldRequests.current.push(request);
      else setState((current) => applyControlRequests(current, [request], now));
      // Whether it shows depends on the view's ticket only, which no event changes.
      return withControlRequest(latestStateRef.current, request, now).shown;
    },
    onReady: (errors, painted) => {
      // A page whose document came up without a layout (Chromium, a cross-origin frame whose
      // embedding page loaded again under load, #152) shows the viewer a blank frame that takes no
      // input: nothing the viewer typed is in it, so it is entered again, at most twice per page.
      if (!painted && repaints.current < REPAINT_LIMIT) {
        repaints.current += 1;
        mark("", { frameRepaints: String(repaints.current) });
        void entries
          .enter((signal) =>
            frameTicket(target.apiBase, session.csrf, ticket.version.number, signal),
          )
          .then((next) => {
            if (next === undefined) return;
            setFocusFrame(frameHasFocus());
            setTicket(next);
          })
          .catch(() => setProblem(FRAME_WORDS.unreachable));
        return;
      }
      mark("ready");
      setPageReady(ticket.viewId);
      // One report per page, where the server's operator asks for it (#167): how long the page
      // took to be ready from the shell's own start, and its errors; nothing of the viewer.
      if (chrome?.performance && !performanceSent.current) {
        performanceSent.current = true;
        void reportPerformance(target.apiBase, session.csrf, {
          versionId: ticket.version.id,
          loadMs: Math.round(performance.now()),
          errors,
        }).catch(() => undefined);
      }
    },
    onPositions: (positions) => review.onPositions(positions),
    onSurfaces: (sets) => setSurfaces(sets),
    onSelection: (rect) => review.onSelection(rect),
    onPage: (path) => {
      setState((current) => ({ ...current, page: path }));
      mark("", { shellPage: path });
    },
    onGreeted: () => entries.greeted(),
    onFrameSessionEntered: () => {
      mark("", { frameSession: "entered" });
      setBootstrapping(false);
    },
    onFrameSessionFailed: (failure) => {
      mark("", { frameSession: failure.reason });
      // A refused entry (a spent ticket after the frame reloaded by itself) is entered again with
      // a new ticket (D157); a browser without service workers in frames is told what to do.
      if (failure.reason === "refused") return;
      setSessionFailed(true);
      setProblem(FRAME_WORDS.frameSession);
    },
    onInitialized: (kind) => {
      setFrameKind(kind);
      // A page that greets after the shell gave up on it (it kept trying on its own) is here.
      setProblem((current) => (current === FRAME_WORDS.unreachable ? undefined : current));
    },
    onWrongVersion: () => {
      // The frame session serves the version it last entered, which another tab may have moved
      // on (D98 item 5): this view's version is entered again. Several in a row mean two tabs
      // keep moving it, and the viewer is told instead of the frame reloading without end.
      const now = Date.now();
      reentries.current = reentries.current.filter((at) => now - at < REENTRY_WINDOW_MS);
      reentries.current.push(now);
      mark("", { frameReentries: String(reentries.current.length) });
      if (reentries.current.length > REENTRY_LIMIT) {
        setProblem(BANNER_WORDS.movedByOtherTab);
        return;
      }
      void entries
        .enter((signal) => frameTicket(target.apiBase, session.csrf, ticket.version.number, signal))
        .then((next) => {
          if (next === undefined) return;
          setFocusFrame(frameHasFocus());
          setTicket(next);
        })
        .catch(() => setProblem(BANNER_WORDS.movedByOtherTab));
    },
  };

  /**
   * Signs this page out (MT-06): what the frame holds is saved first, as the account's; the page's
   * session goes back to this browser's anonymous viewer for the route; and the frame enters again
   * with a ticket for that viewer, which ends the frame session that acted as the account. The
   * next sign-in on this page asks the person to name themselves again.
   */
  const signOutPage = async (): Promise<void> => {
    const routeId = target.routeId;
    if (routeId === undefined) return;
    await flushFrame("switch");
    const answer = await signOutViewer(
      target.apiBase,
      session.csrf,
      await routeBrowserKey(routeId),
    );
    markSignedOut(routeId);
    mark("", { shellSignedOut: "yes" });
    // On to the API origin's own sign-out, so this browser's sign-in there ends too and the next
    // person signs in through their provider, then back to this page (MT-06's review).
    const away =
      answer.signOut !== undefined
        ? keepSignOut(routeId, answer.signOut, location.pathname)
        : undefined;
    if (away !== undefined) {
      location.assign(away);
      return;
    }
    // Every ticket asked for now is the anonymous viewer's; one the frame's greeting dropped is
    // asked for again, so the frame never stays the account's.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const next = await entries.enter((signal) =>
        frameTicket(target.apiBase, session.csrf, ticket.version.number, signal),
      );
      if (next === undefined) continue;
      reloads.current = 0;
      setFocusFrame(frameHasFocus());
      setTicket(next);
      return;
    }
    // The page is signed out already: a frame that couldn't enter again mustn't stay the
    // account's, so the page loads again, its session (stored, as a signed-in page's is) entering
    // as the anonymous viewer.
    location.reload();
  };

  const doSubmit = async (): Promise<void> => {
    if (!armedRef.current) return;
    setConfirming(false);
    setBusy("submit");
    setProblem(undefined);
    try {
      const kind = frameKindRef.current;
      const flushed = kind === "loading" ? undefined : await flushFrame("submit");
      const refused = submitRevision(kind, flushed, 0);
      if ("problem" in refused) {
        setProblem(submitProblem(refused.problem));
        return;
      }
      let current = latestStateRef.current;
      if (flushed) {
        await caughtUp(Number(flushed.revision));
        current = latestStateRef.current;
        // A stream still behind the revision the page confirmed (the shell's page just loaded, a
        // poll held back under load) would judge required answers from a draft older than what
        // the viewer saw, and refuse a Submit nothing blocks (#194, #85): the shell reads its own
        // source once more, now, before it judges.
        if (current.revision < Number(flushed.revision)) {
          const snapshot = await readSnapshot(target.apiBase, ticket.viewId);
          if (snapshot) {
            setState((latest) => withSnapshot(latest, snapshot));
            current = withSnapshot(current, snapshot);
          }
        }
      }
      const found = blockersOf(current, flushed?.blockers ?? []);
      if (found.length > 0) {
        setBlocked(found);
        return;
      }
      setBlocked([]);
      if (flushed?.unsaved) {
        setProblem(submitProblem("UNSAVED"));
        return;
      }
      const planned = submitRevision(kind, flushed, current.revision);
      if (!("revision" in planned)) return;
      const revision = planned.revision;
      const submission = await submit(
        target.apiBase,
        session.csrf,
        ticket.viewId,
        String(revision),
      );
      setState((latest) => withSubmission(latest, submission));
      void refreshReview.current();
    } catch (error) {
      if (error instanceof ShellError && error.code === "MOSTRA_SUBMIT_ALREADY") {
        const existing = (error.body as { submission?: ViewState["submission"] } | undefined)
          ?.submission;
        if (existing) setState((latest) => withSubmission(latest, existing));
      }
      setProblem(submitProblem(error instanceof ShellError ? error.code : "NETWORK"));
    } finally {
      setBusy(undefined);
    }
  };

  const onSubmit = (): void => {
    if (!armedRef.current) return;
    if (state.submitConfirm !== undefined) {
      // The question is a control of its own: armed only after it appears, so a second click
      // meant for the first never answers it.
      setShownAt(Date.now());
      setConfirming(true);
    } else void doSubmit();
  };

  const doChoose = async (reviewSetId: string, candidateId: string, label?: string) => {
    setBusy("choose");
    setProblem(undefined);
    try {
      let base = String(latestStateRef.current.revision);
      // The viewer's explicit choice wins over a change they hadn't seen: retried on its revision.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const result = await choose(target.apiBase, session.csrf, {
          viewId: ticket.viewId,
          baseRevision: base,
          reviewSetId,
          candidateId,
          ...(label !== undefined ? { label } : {}),
        });
        const conflict = result.conflicts[0];
        if (!conflict) break;
        base = conflict.revision;
      }
    } catch (error) {
      setProblem(submitProblem(error instanceof ShellError ? error.code : "NETWORK"));
    } finally {
      setBusy(undefined);
    }
  };

  const submitShown = showsSubmit(state);
  const submitted =
    state.closed || (state.submission !== undefined && state.ticket.policy.policy === "once");
  const chooses = showsChoose(state) ? [...state.chooses.values()] : [];
  const versionLabel = `Version ${ticket.version.number}`;

  // A hosted page's chrome (D161), and the interstitial a server's policy may put before it: the
  // frame isn't made until the person chose to go on.
  if (chrome?.interstitial && !passed) {
    return (
      <Interstitial
        chrome={chrome}
        onContinue={() => {
          passInterstitial(target.routeId);
          // A frame ticket lives a minute: one this old is asked again with the page.
          if (Date.now() - interstitialAt > 45_000) location.reload();
          else setPassed(true);
        }}
      />
    );
  }

  // A `verify` run (D138) measures the page alone: the frame fills the viewport, at exactly the
  // size verify renders, with none of the shell's chrome. Sessions, tickets and the bridge are the
  // same as a viewer's, and `data-shell` still says when the page is ready.
  if (ticket.target === "verify") {
    return (
      <div className="mostra-verify" data-mostra-verify="">
        <Frame
          key={ticket.viewId}
          focus={false}
          title={session.artifact.title}
          ticket={ticket}
          handlers={handlers}
          onBridge={onBridge}
          onLoaded={onFrameLoaded}
        />
      </div>
    );
  }

  // The status beside Submit (D171 item 7): the page's save state once its runtime reports it,
  // "Connecting…" until then, never a "Saved" nobody confirmed (Claude review finding 4), and once
  // the answer is in, sent. A version built before WP-07 reports none, and none is shown.
  const saveState = frameKind === "loading" ? "connecting" : state.save;
  // Where the submission stands, in place of a receipt over the page (D175 item 12): while the
  // draft is what was submitted, the status says Submitted, then each host's delivery (IN-13), or
  // on a hosted link only that the answer was sent (D165 item 1a).
  // Any hosted link, with the operator's chrome or without (a self-hosted server with no operator
  // module): its respondent learns that the answer was sent, never its delivery (D165 item 1a;
  // WP-20's review, finding 8).
  const standing = submissionStanding(state, hosted() || Boolean(chrome));
  const statusKind: StatusKind = standing?.kind ?? (saveState as StatusKind);
  const statusWords = STATUS_WORDS[statusKind];
  const deliveryLines: DeliveryLine[] = (standing?.deliveries ?? []).map((delivery) => ({
    key: delivery.deliveryId,
    state: delivery.state,
    text:
      delivery.state === "delivered"
        ? DELIVERY_WORDS.deliveredTo(delivery.owner)
        : delivery.state === "pending"
          ? DELIVERY_WORDS.pendingTo(delivery.owner)
          : DELIVERY_WORDS.undeliverableTo(delivery.owner, delivery.reason),
  }));
  const staleNote =
    standing?.stale === true ? DELIVERY_WORDS.stale(state.latest.number) : undefined;
  const showsStatus = frameKind !== "legacy";
  // The page is opening (#289): until it says it is ready, the frame is covered with a quiet
  // loading sign, never over a page that can't say so (a version built before WP-07), a problem the
  // viewer is told, or a page that greeted long ago and never said it rendered.
  const opening =
    pageReady !== ticket.viewId && frameKind !== "legacy" && problem === undefined && !openedLong;

  return (
    <div className="mostra-page" data-mostra-folded={folded ? "" : undefined}>
      <header className="mostra-rail" hidden={folded}>
        <div className="mostra-label">
          {(!chrome || chrome.madeWith) && <MostraMark className="mostra-rail-mark" />}
          <div className="mostra-label-text">
            <div className="mostra-title">{session.artifact.title}</div>
            {chrome ? (
              <SenderLine chrome={chrome} />
            ) : (
              <div className="mostra-subtitle">
                {versionLabel}
                {state.viewer?.name ? ` · ${state.viewer.name}` : ""}
              </div>
            )}
          </div>
        </div>
        {chrome && target.routeId !== undefined && (
          <ViewerChip
            chrome={chrome}
            apiBase={target.apiBase}
            csrf={session.csrf}
            routeId={target.routeId}
            onSignOut={signOutPage}
          />
        )}
        {reviews && <CommentButton review={review} />}
        <div
          className="mostra-actionbar"
          data-mostra-dock={submitShown || chooses.length > 0 ? "" : undefined}
        >
          {showsStatus && (
            <StatusIndicator
              kind={statusKind}
              words={statusWords}
              save={saveState}
              deliveries={deliveryLines}
              {...(staleNote !== undefined ? { stale: staleNote } : {})}
            />
          )}
          {(submitShown || chooses.length > 0) && (
            <div
              className="mostra-trusted"
              data-mostra-trusted=""
              data-mostra-armed={armed ? "" : undefined}
              onPointerEnter={() => {
                pointerInZone.current = true;
              }}
              onPointerLeave={releaseHeld}
            >
              {chooses.map((request) => {
                const current = request.candidates.find((c) => c.id === request.current);
                if (!current) return null;
                const label = current.label ?? current.id;
                const chosen = choiceOf(state, request.reviewSetId) === current.id;
                return (
                  <button
                    key={request.reviewSetId}
                    type="button"
                    className="mostra-button"
                    data-mostra-choose={request.reviewSetId}
                    title={chosen ? CONTROL_WORDS.chosen(label) : CONTROL_WORDS.choose(label)}
                    disabled={!armed || chosen || busy !== undefined || state.closed}
                    onClick={() => {
                      if (armedRef.current) {
                        void doChoose(request.reviewSetId, current.id, current.label);
                      }
                    }}
                  >
                    {/* On a phone the label gives way before the Submit does (#182). */}
                    <span className="mostra-button-text">
                      {chosen ? CONTROL_WORDS.chosen(label) : CONTROL_WORDS.choose(label)}
                    </span>
                  </button>
                );
              })}
              {submitShown && (
                <button
                  type="button"
                  id="mostra-submit"
                  className="mostra-button mostra-primary"
                  disabled={!armed || submitted || busy !== undefined}
                  onClick={onSubmit}
                >
                  <span className="mostra-button-text">
                    {submitted
                      ? CONTROL_WORDS.submitted
                      : busy === "submit"
                        ? CONTROL_WORDS.submitting
                        : (state.submitLabel ?? CONTROL_WORDS.submit)}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
        <div className="mostra-tools">
          {!chrome && <AppearanceButton />}
          <FoldButton id="mostra-fold" folded={false} onToggle={() => fold(true)} />
        </div>
      </header>
      <PausedNotice ticket={ticket} />
      {/* After an answer is sent, one quiet line, where the server's operator turns it on (D161). */}
      {chrome?.afterSubmit !== undefined && standing?.kind === "sent" && (
        <div className="mostra-following mostra-after-submit" data-mostra-after-submit="">
          {chrome.madeWith?.href?.startsWith("https:") ? (
            <a href={chrome.madeWith.href} rel="noopener noreferrer" target="_blank">
              {chrome.afterSubmit}
            </a>
          ) : (
            chrome.afterSubmit
          )}
        </div>
      )}
      {chrome && sessionUnstored() && (
        <div className="mostra-banner mostra-warn" data-mostra-storage="unsaved" role="status">
          <div>{HOSTED_WORDS.storageFull}</div>
        </div>
      )}
      {state.memoryOnly && (
        <div className="mostra-banner mostra-warn" data-mostra-journal="memory" role="status">
          <div>
            <strong>{JOURNAL_WORDS.memory}</strong> <span>{JOURNAL_WORDS.memoryDetail}</span>
          </div>
        </div>
      )}
      {state.ticket.devPreview && (
        <div className="mostra-banner mostra-dev" data-mostra-dev-preview="" role="status">
          <div>
            <strong>{DEV_WORDS.preview}</strong>
          </div>
        </div>
      )}
      {state.serverParked && (
        <div className="mostra-banner mostra-warn" data-mostra-server-notice="parked" role="alert">
          <div>
            <strong>{SERVER_WORDS.parked}</strong> <span>{SERVER_WORDS.parkedDetail}</span>
          </div>
        </div>
      )}
      {newer && later !== state.latest.number && (
        <div
          className="mostra-banner"
          data-mostra-banner={String(state.latest.number)}
          role="status"
        >
          <div>
            <strong>{BANNER_WORDS.available(state.latest.number)}</strong>
            {newOrphans !== undefined && newOrphans > 0 && (
              <span className="mostra-warn" data-mostra-banner-orphans={String(newOrphans)}>
                {" "}
                {BANNER_WORDS.orphans(newOrphans)}
              </span>
            )}
            {heldBy === "unsaved" && <span> {BANNER_WORDS.heldUnsaved}</span>}
            {heldBy === "orphans" && <span> {BANNER_WORDS.heldOrphans}</span>}
          </div>
          <div className="mostra-actions">
            <button
              type="button"
              className="mostra-link"
              data-mostra-switch=""
              disabled={busy !== undefined}
              onClick={() => void switchVersion()}
            >
              {BANNER_WORDS.switch}
            </button>
            <button
              type="button"
              className="mostra-link"
              data-mostra-follow={follow ? "on" : "off"}
              onClick={toggleFollow}
            >
              {follow ? BANNER_WORDS.unfollow : BANNER_WORDS.follow}
            </button>
            <button
              type="button"
              className="mostra-link"
              onClick={() => setLater(state.latest.number)}
            >
              {BANNER_WORDS.later}
            </button>
          </div>
        </div>
      )}
      {!newer && follow && !ticket.pinned && (
        <div className="mostra-following" data-mostra-follow="on">
          {BANNER_WORDS.following}{" "}
          <button type="button" className="mostra-link" onClick={toggleFollow}>
            {BANNER_WORDS.unfollow}
          </button>
        </div>
      )}
      <main className="mostra-stage">
        {/* One frame element per view: a switch or a re-entry loads a new browsing context instead
            of navigating the old one, so it adds no entry to the tab's history (Back never takes
            the frame to a spent ticket) and nothing of the old page lingers. */}
        <div className="mostra-frame-box" data-mostra-commenting={review.mode ? "" : undefined}>
          <Frame
            key={ticket.viewId}
            focus={focusFrame}
            title={session.artifact.title}
            ticket={ticket}
            handlers={handlers}
            onBridge={onBridge}
            onLoaded={onFrameLoaded}
          />
          {opening && <PageLoading label={LOADING_WORDS.page} />}
          {reviews && <ReviewLayer review={review} page={state.page} />}
        </div>
        {reviews && review.panel && (
          <ReviewPanel
            review={review}
            apiBase={target.apiBase}
            candidates={candidateLabels}
            page={state.page}
          />
        )}
        {(problem !== undefined || blocked.length > 0) && (
          <aside
            className="mostra-problem"
            role="alert"
            data-mostra-blockers={String(blocked.length)}
          >
            {problem !== undefined && <p>{problem}</p>}
            {blocked.length > 0 && (
              <>
                <h2>{BLOCKER_WORDS.heading(blocked.length)}</h2>
                <ul>
                  {blocked.slice(0, BLOCKERS_LISTED).map((blocker) => (
                    <li key={blocker.fieldId}>
                      <button
                        type="button"
                        className="mostra-link"
                        data-mostra-blocker={blocker.fieldId}
                        onClick={() => {
                          // The frame gets the focus first: a page can't take it from its
                          // parent by itself (Firefox).
                          document.querySelector<HTMLIFrameElement>("iframe.mostra-frame")?.focus();
                          bridge.current?.notify(mostraFieldFocus, { id: blocker.fieldId });
                        }}
                      >
                        {blocker.label ?? blocker.fieldId}
                      </button>{" "}
                      {BLOCKER_WORDS.reason(blocker.reason)}
                    </li>
                  ))}
                  {blocked.length > BLOCKERS_LISTED && (
                    <li data-mostra-blockers-more="">
                      {BLOCKER_WORDS.more(blocked.length - BLOCKERS_LISTED)}
                    </li>
                  )}
                </ul>
              </>
            )}
          </aside>
        )}
        <Orphans orphans={orphans} />
      </main>
      {chrome && !folded && (
        <HostedFooter chrome={chrome} apiBase={target.apiBase} csrf={session.csrf} />
      )}
      {folded && (
        <div className="mostra-folded" data-mostra-folded-bar="">
          {showsStatus && <StatusIndicator kind={statusKind} words={statusWords} quiet />}
          {chrome && <AppearanceButton />}
          <FoldButton id="mostra-unfold" folded onToggle={() => fold(false)} />
        </div>
      )}
      {confirming && (
        <div className="mostra-dialog-backdrop">
          <div
            ref={confirmDialog}
            className="mostra-dialog"
            role="alertdialog"
            aria-modal="true"
            data-mostra-confirm=""
          >
            {/* The page's words, never the shell's: set apart and captioned (MT-08, AJ-50). */}
            <FromPage
              caption={CONTROL_WORDS.fromPage}
              text={state.submitConfirm ?? ""}
              data="confirm"
            />
            <div className="mostra-actions">
              <button type="button" className="mostra-button" onClick={() => setConfirming(false)}>
                {CONTROL_WORDS.cancel}
              </button>
              <button
                type="button"
                className="mostra-button mostra-primary"
                data-mostra-confirm-submit=""
                disabled={!armed}
                onClick={() => void doSubmit()}
              >
                {state.submitLabel ?? CONTROL_WORDS.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
