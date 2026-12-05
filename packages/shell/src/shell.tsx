/**
 * The shell (ARCHITECTURE §5, SH-01): the trusted page on its own origin that hosts the artifact's
 * frame. It exchanges the link's token for its session, strips the token from the address bar,
 * gets a single-use ticket for the frame and talks to the frame only over the validated bridge.
 * Trusted controls, the version banner and the review overlay join it in WP-07 and WP-20; the
 * frame never renders any of them, and it can't replace this page with one of its own (D98 item 7).
 */

import { type ReactElement, useEffect, useState } from "react";
import {
  type Conflict,
  exchange,
  type FrameTicket,
  frameTicket,
  readSession,
  ShellError,
  type ShellSession,
  signInFinish,
} from "./api.ts";
import { bootMark } from "./boot-marks.ts";
import { PageLoading } from "./chrome.tsx";
import {
  clearSignedOut,
  enterRoute,
  forgetSession,
  keepSession,
  takeSignIn,
  takeSignOut,
} from "./hosted.ts";
import { type Credential, credentialFrom, parseTarget, type ShellTarget } from "./location.ts";
import { describeLink, explain, prefersOffered } from "./messages.ts";
import { mark, ViewerPage } from "./viewer.tsx";
import { LOADING_WORDS } from "./words.ts";

/**
 * What the shell exposes on `<html>` for people's tools and Mostra's tests: `data-shell` is
 * `loading`, `choosing` (two links met), `framed` (the frame is loading), `initialized` (the
 * bridge handshake finished), `ready` (the page rendered) or `error`; `data-shell-error` carries
 * the diagnostic code. `data-shell-version`, `-latest`, `-view`, `-save` and `-page` follow the
 * view (WP-07).
 */
type State =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly code: string }
  | {
      readonly kind: "choosing";
      readonly target: ShellTarget;
      readonly token: Credential;
      readonly conflict: Conflict;
    }
  | {
      readonly kind: "framed";
      readonly target: ShellTarget;
      readonly session: ShellSession;
      readonly ticket: FrameTicket;
    };

const errorState = (error: unknown): State => ({
  kind: "error",
  code: error instanceof ShellError ? error.code : "MOSTRA_HOST_INTERNAL_ERROR",
});

/** Gets the frame's ticket for a session. */
async function frame(target: ShellTarget, session: ShellSession): Promise<State> {
  try {
    if (session.artifact.title) document.title = session.artifact.title;
    const ticket = await frameTicket(target.apiBase, session.csrf, target.version);
    return { kind: "framed", target, session, ticket };
  } catch (error) {
    return errorState(error);
  }
}

/**
 * A page's sign-in comes back here (`/_mostra/signin` on the apex, INTERFACES §18.4): the code is
 * redeemed for the route that started it, with this tab's PKCE verifier, once `iss` names the
 * authorization server that was asked (RFC 9207). The page opens again afterwards, as its account.
 */
async function signInReturn(): Promise<State> {
  const params = new URLSearchParams(location.search);
  // The code leaves the address bar at once.
  history.replaceState(null, "", location.pathname);
  const pending = takeSignIn();
  const code = params.get("code");
  const state = params.get("state");
  if (!pending || code === null || state === null || state !== pending.state) {
    return { kind: "error", code: "SIGN_IN_FAILED" };
  }
  if (params.get("iss") !== pending.issuer) return { kind: "error", code: "SIGN_IN_FAILED" };
  enterRoute(pending.routeId);
  const apiBase = `/a/${pending.routeId}/_mostra`;
  try {
    const session = await readSession(apiBase);
    await signInFinish(apiBase, session.csrf, { code, verifier: pending.verifier, state });
    clearSignedOut(pending.routeId);
  } catch {
    return { kind: "error", code: "SIGN_IN_FAILED" };
  }
  // Back to the page, on this origin only.
  location.replace(pending.back.startsWith("/a/") ? pending.back : `/a/${pending.routeId}`);
  return { kind: "loading" };
}

/** Opens the page: exchanges the link's token, or reads the session the browser has. */
async function open(): Promise<State> {
  if (location.pathname === "/_mostra/signin") return signInReturn();
  // Back from the API origin's own sign-out (MT-06): to the page that started it, once.
  if (location.pathname === "/_mostra/signed-out") {
    const back = takeSignOut(new URLSearchParams(location.search).get("state"));
    history.replaceState(null, "", location.pathname);
    if (back === undefined) return { kind: "error", code: "SIGN_OUT_RETURN" };
    location.replace(back);
    return { kind: "loading" };
  }
  const target = parseTarget(location.pathname);
  if (!target) return { kind: "error", code: "NO_ARTIFACT" };
  const token = credentialFrom(location.hash);
  if (target.routeId !== undefined) enterRoute(target.routeId);
  // The token (or launch ticket) leaves the address bar before anything else happens, so it isn't
  // kept in history, bookmarks or screenshots of this page (D97). A hosted shell keeps it until
  // its session's secret is stored, so a reload still has the link (INTERFACES §18.4).
  const strip = (): void => history.replaceState(null, "", location.pathname + location.search);
  if (token !== undefined && target.routeId === undefined) strip();
  try {
    bootMark("session-asked");
    const session =
      token !== undefined
        ? await exchange(target.apiBase, token, false, target.routeId)
        : await readSession(target.apiBase);
    bootMark("session-read");
    if (target.routeId !== undefined && token !== undefined) {
      const kept = session.session !== undefined && keepSession(session.session);
      if (kept) strip();
    }
    return frame(target, session);
  } catch (error) {
    // A hosted session whose link was revoked or expired is forgotten: the link opens it again.
    if (
      target.routeId !== undefined &&
      error instanceof ShellError &&
      (error.status === 401 || error.status === 410)
    ) {
      forgetSession();
    }
    // Another link's session is live: the viewer chooses (D98 item 8).
    if (
      token !== undefined &&
      error instanceof ShellError &&
      error.code === "MOSTRA_HYGIENE_SESSION_CONFLICT"
    ) {
      return { kind: "choosing", target, token, conflict: error.body as Conflict };
    }
    return errorState(error);
  }
}

/**
 * The choice between the link the browser has and the link just opened (D98 item 8). Each says
 * whose it is; when the opened link is someone's personal link and the open one isn't, using it
 * is the first choice, since keeping a shared link answers as nobody in particular (#184).
 */
function Choice(props: {
  readonly current: Conflict["current"];
  readonly offered: Conflict["offered"];
  readonly onKeep: () => void;
  readonly onReplace: () => void;
}): ReactElement {
  const personalFirst = prefersOffered(props);
  const keep = (
    <button
      key="keep"
      type="button"
      className={personalFirst ? "mostra-button" : "mostra-button mostra-primary"}
      onClick={props.onKeep}
    >
      Keep the link I have
    </button>
  );
  const replace = (
    <button
      key="replace"
      type="button"
      className={personalFirst ? "mostra-button mostra-primary" : "mostra-button"}
      onClick={props.onReplace}
    >
      {personalFirst ? "Use the personal link" : "Use the new link"}
    </button>
  );
  return (
    <main className="mostra-shell mostra-notice">
      <div className="mostra-card">
        <h1>This artifact is already open here with another link</h1>
        <p>The link you have open: {describeLink(props.current)}</p>
        <p>The link you just opened: {describeLink(props.offered)}</p>
        <div className="mostra-actions">{personalFirst ? [replace, keep] : [keep, replace]}</div>
      </div>
    </main>
  );
}

/** The shell page. */
export function Shell(): ReactElement {
  const [state, setState] = useState<State>({ kind: "loading" });
  const show = (next: State): void => {
    if (next.kind === "error") mark("error", { shellError: next.code });
    if (next.kind === "choosing") mark("choosing");
    setState(next);
  };
  useEffect(() => {
    mark("loading");
    // A page the browser brings back from its back/forward cache shows what it showed when it was
    // left: a viewer since signed out (MT-06), a ticket long spent. A hosted shell starts again.
    const restored = (event: PageTransitionEvent): void => {
      if (event.persisted && location.pathname.startsWith("/a/rte_")) location.reload();
    };
    window.addEventListener("pageshow", restored);
    void open().then(show);
    return () => window.removeEventListener("pageshow", restored);
  }, []);
  if (state.kind === "loading") {
    return (
      <main className="mostra-shell" aria-busy="true">
        <PageLoading label={LOADING_WORDS.page} />
      </main>
    );
  }
  if (state.kind === "choosing") {
    const { target, token, conflict } = state;
    const choose = (session: Promise<ShellSession>): void => {
      setState({ kind: "loading" });
      mark("loading");
      void session.then(
        (next) => {
          // A hosted shell kept the link's token in the address bar until a session was settled.
          if (target.routeId !== undefined && next.session === undefined) {
            history.replaceState(null, "", location.pathname + location.search);
          }
          return frame(target, next).then(show);
        },
        (error: unknown) => show(errorState(error)),
      );
    };
    return (
      <Choice
        current={conflict.current}
        offered={conflict.offered}
        onKeep={() => choose(readSession(target.apiBase))}
        onReplace={() =>
          choose(
            exchange(target.apiBase, token, true, target.routeId).then((next) => {
              if (next.session !== undefined && keepSession(next.session)) {
                history.replaceState(null, "", location.pathname + location.search);
              }
              return next;
            }),
          )
        }
      />
    );
  }
  if (state.kind === "error") {
    const { title, detail } = explain(state.code);
    return (
      <main className="mostra-shell mostra-notice">
        <div className="mostra-card">
          <h1>{title}</h1>
          <p>{detail}</p>
          <p className="mostra-code" translate="no">
            {state.code}
          </p>
        </div>
      </main>
    );
  }
  return <ViewerPage target={state.target} session={state.session} ticket={state.ticket} />;
}
