/**
 * Diagnostic codes of the REMOTE area.
 */
import type { AreaCatalog } from "../spec.ts";

/** The codes of the REMOTE area, in the order they were added. */
export const remoteDiagnosticCodes = [
  "MOSTRA_REMOTE_CONFIG_INVALID",
  "MOSTRA_REMOTE_LOGIN_FAILED",
  "MOSTRA_REMOTE_UNREACHABLE",
  "MOSTRA_REMOTE_OWNER_OFFLINE",
  "MOSTRA_REMOTE_QUEUE_FULL",
  "MOSTRA_REMOTE_NOT_OWNER_INSTANCE",
  "MOSTRA_REMOTE_SIGN_IN_REQUIRED",
  "MOSTRA_REMOTE_RATE_LIMITED",
  "MOSTRA_REMOTE_PAUSED_BY_OPERATOR",
  "MOSTRA_REMOTE_LIMIT_REACHED",
  "MOSTRA_REMOTE_OPERATOR_UNAVAILABLE",
  "MOSTRA_REMOTE_NO_INSTANCE",
  "MOSTRA_REMOTE_UNDER_REVIEW",
  "MOSTRA_REMOTE_HOME_SUSPENDED",
  "MOSTRA_REMOTE_HOME_MOVING",
  "MOSTRA_REMOTE_AUTHORING_OFF",
  "MOSTRA_REMOTE_PAGE_RUNS_CODE",
  "MOSTRA_REMOTE_STORAGE_FULL",
  "MOSTRA_REMOTE_STATE_ELSEWHERE",
  "MOSTRA_REMOTE_STATE_NOT_CARRIED",
  "MOSTRA_REMOTE_AUTHORING_BUSY",
  // gen:codes
] as const;

/** The codes of the REMOTE area. */
export type RemoteDiagnosticCode = (typeof remoteDiagnosticCodes)[number];

/** The REMOTE area's catalog entries. */
export const remoteDiagnostics: AreaCatalog<RemoteDiagnosticCode> = {
  MOSTRA_REMOTE_CONFIG_INVALID: {
    severity: "error",
    phase: "host",
    title: "Remote server configuration can't be used",
    hint: "Fix the configuration key the message names, then start mostra-runtime server again.",
    docs: {
      explanation:
        "`mostra-runtime server` reads its configuration (the file `--config` names and `MOSTRA_SERVER_*` variables) before it serves anything, and stops when a key is missing, of the wrong type or out of range, naming the key. Nothing was served.",
      fix: "Correct the key the message names: `apiOrigin` must be an `https:` origin (or `http:` on loopback), and `domains.active` a host name.",
    },
  },
  MOSTRA_REMOTE_LOGIN_FAILED: {
    severity: "error",
    phase: "host",
    title: "Signing in to a remote server failed",
    hint: "Run mostra login again, and approve the code on the server's page within ten minutes.",
    docs: {
      explanation:
        "Signing this home in to a remote server didn't finish: the code expired, the person refused it, the server refused the client, or the binding's access token was refused (revoked, expired, or for another server). Nothing of the home changed; artifacts it owns on that server stay its own.",
      fix: "Sign in to the server again and approve the code on the page it names. A refusal you didn't expect means the sign-in was revoked on the server.",
    },
  },
  MOSTRA_REMOTE_UNREACHABLE: {
    severity: "error",
    phase: "host",
    title: "The remote server can't be reached",
    hint: "Check the network and the server's address, then try again; mostra status shows the link.",
    docs: {
      explanation:
        "The owner instance couldn't reach the remote server that holds this hosted artifact, so a write that must go there (its artifact state, a live value) was refused, never applied locally alone (D165 item 1). Nothing was lost: a page's edit stays in its journal and is sent again.",
      fix: "Run `mostra status` to see each server's link. When the server is back the link reconnects by itself; then write again.",
    },
  },
  MOSTRA_REMOTE_OWNER_OFFLINE: {
    severity: "error",
    phase: "host",
    title: "The artifact's owner instance is offline",
    hint: "Start Mostra on the machine that shared the page, or try again once it is back.",
    docs: {
      explanation:
        "A hosted page called server code its owner instance runs, and the owner instance isn't connected. A plain call isn't kept, so it is refused at once; an action run waits or fails as the artifact's `hosted.offline` says.",
      fix: 'Start Mostra on the owner\'s machine (`mostra daemon start`, or `mostra daemon install` for always-on). An action that must work while the owner is away should be an action run with `hosted.offline.actions: "queue"`.',
    },
  },
  MOSTRA_REMOTE_QUEUE_FULL: {
    severity: "error",
    phase: "host",
    title: "Too many runs wait for the owner",
    hint: "Wait for the owner to come back and work through its queue, then press again.",
    docs: {
      explanation:
        "The artifact's owner instance is offline and as many runs as the server allows already wait for it, or the server's operator allows no more waiting runs for this account now (its `limits` port, `run.wait`, whose message is the operator's own), so this one was refused before anything was recorded. Runs already waiting keep their place.",
      fix: "Bring the owner instance back online: waiting runs then go out in the order they were made. The cap is the server's `relay.waitingRunsPerArtifact` setting, or the operator's limit its message names; its `Retry-After`, when present, says when to try again.",
    },
  },
  MOSTRA_REMOTE_NOT_OWNER_INSTANCE: {
    severity: "error",
    phase: "host",
    title: "Another instance owns this hosted artifact",
    hint: "Share or push this artifact from its owner instance, named in the message.",
    docs: {
      explanation:
        "A hosted artifact has one owner instance: the one that shared it. It alone receives the artifact's submissions, relayed runs and authoring, and only it pushes versions of it (D165 item 1b). Another instance of the same account reads and waits through the hosted home.",
      fix: "Run the command on the instance the message names. Moving an artifact to another owner instance isn't part of this release.",
    },
  },
  MOSTRA_REMOTE_SIGN_IN_REQUIRED: {
    severity: "error",
    phase: "host",
    title: "This action needs a signed-in viewer",
    hint: "Sign in from the page's chrome, or have the owner allow this for anyone with the link.",
    docs: {
      explanation:
        "On a hosted link, an action that runs on the owner's machine, or a submission when the artifact asks for it, needs a viewer signed in (D159, D165 item 13). Nothing was recorded.",
      fix: 'Sign in with the page\'s Sign in. An owner who wants anyone with the link to run actions sets `hosted: { actions: "link" }` in the manifest (and `submissions: "link"` for answers).',
    },
  },
  MOSTRA_REMOTE_RATE_LIMITED: {
    severity: "error",
    phase: "host",
    title: "Too many requests on this link",
    hint: "Try again after the time the answer's Retry-After gives.",
    docs: {
      explanation:
        "Too many requests of this kind came through one link or one address in a short time, past the server's `rateLimits`. Nothing was recorded, and a draft stays as it was.",
      fix: "Wait for the `Retry-After` the answer carries and try again. The limits are the server's `rateLimits` settings.",
    },
  },
  MOSTRA_REMOTE_PAUSED_BY_OPERATOR: {
    severity: "error",
    phase: "host",
    title: "Paused by the server's operator",
    hint: "Contact the server's operator: only the operator resumes a pause it made.",
    docs: {
      explanation:
        "The server's operator paused this hosted artifact, and an owner can't undo an operator's pause (D165 item 14). Views keep working and the links stay valid.",
      fix: "Ask the server's operator why it was paused and to resume it.",
    },
  },
  MOSTRA_REMOTE_LIMIT_REACHED: {
    severity: "error",
    phase: "host",
    title: "The server's limit refused this",
    hint: "Read the message for the server's limit, and try again once it allows the operation.",
    docs: {
      explanation:
        "The server's operator refused the operation for this account (its `limits` port): a share, a version push, a link, a view, a submission, an action or an MCP call. The message is the operator's own. A refused submission keeps its draft.",
      fix: "Follow the operator's message; its `Retry-After`, when present, says when to try again.",
    },
  },
  MOSTRA_REMOTE_OPERATOR_UNAVAILABLE: {
    severity: "error",
    phase: "host",
    title: "The server's operator didn't answer",
    hint: "Try again in a moment; the server's operator didn't answer in time.",
    docs: {
      explanation:
        "The server's operator module didn't answer in time (2 s for limits, 5 s for sign-in), so an operation that creates something (a share, a push, a link, authoring, a sign-in) was refused rather than allowed blind. Views, drafts and submissions never wait for it, and existing sessions keep working.",
      fix: "Try again; if it lasts, the server's operator has to fix its operator module.",
    },
  },
  MOSTRA_REMOTE_NO_INSTANCE: {
    severity: "error",
    phase: "host",
    title: "No owner instance connected",
    hint: "Start Mostra on the machine linked to this account (mostra daemon start), then try again.",
    docs: {
      explanation:
        "Creating, verifying and publishing from a chat host run on the account's default owner instance, through the relay (D165 item 5), and no default instance is connected to the server now. Reading tools (list, wait, results, state, docs, open) keep working.",
      fix: "Start Mostra on the linked machine (`mostra daemon start`, or `mostra daemon install` to keep it running); link a machine first with `mostra login <server> --authoring`, ticking the box that makes it your machine for chat apps as you approve it.",
    },
  },
  MOSTRA_REMOTE_UNDER_REVIEW: {
    severity: "error",
    phase: "host",
    title: "This page is under review",
    hint: "Nothing to do here: the server's operator is reviewing this page.",
    docs: {
      explanation:
        "The server's operator quarantined this hosted page, or this version of it, while it reviews it. Its data is kept; the page shows a neutral notice instead of its content until the operator releases it.",
      fix: "The owner can ask the server's operator about the review.",
    },
  },
  MOSTRA_REMOTE_HOME_SUSPENDED: {
    severity: "error",
    phase: "host",
    title: "This account's pages are suspended",
    hint: "Contact the server's operator: this account's pages are suspended.",
    docs: {
      explanation:
        "The server's operator suspended this account's hosted home: its pages, its owner instances' bindings, pushes and links are refused until the operator resumes it. Nothing was deleted.",
      fix: "Ask the server's operator to resume the account.",
    },
  },
  MOSTRA_REMOTE_HOME_MOVING: {
    severity: "error",
    phase: "host",
    title: "This account's pages are moving",
    hint: "Try again in a minute: this account's pages are moving between machines.",
    docs: {
      explanation:
        "The server's operator is moving this account's hosted home to another data directory (`drainHome`), so the home is closed here until it serves again. Clients retry; nothing is lost.",
      fix: "Retry shortly; the move ends when the operator releases the home on its new machine.",
    },
  },
  MOSTRA_REMOTE_AUTHORING_OFF: {
    severity: "error",
    phase: "host",
    title: "This machine doesn't build chat apps' pages",
    hint: "To let chat apps build pages on the machine linked to this account, run mostra login <server> --authoring on that machine.",
    docs: {
      explanation:
        "A chat app asked to create, verify or publish a page. That builds the page and runs its code on the account's default machine, and that machine hasn't allowed it. A machine builds chat apps' pages only after someone at it runs `mostra login <server> --authoring`; the server can never turn this on. Reading tools (list, wait, results, state, docs, open) keep working.",
      fix: "On the machine that should build chat apps' pages, run `mostra login <server> --authoring` and, when you approve it, tick the box that makes it your machine for chat apps. Chat apps you've allowed can then run code on that machine.",
    },
  },
  MOSTRA_REMOTE_PAGE_RUNS_CODE: {
    severity: "error",
    phase: "compile",
    title: "This page runs its own code, which needs the person's own machine",
    hint: "Build this page without its own code (a dashboard can take its values from you with live_push instead of a live.ts), or ask the person to link their own computer with mostra login <server> --authoring and create the page again there.",
    docs: {
      explanation:
        "A chat app asked a machine the server's operator runs to build a page that brings code of its own to run outside the browser: server functions or actions, a live source (`live.ts`), a demo's build, a terminal, a plugin, or a Tailwind `@plugin` or `@config`. Such a machine builds and hosts pages that run nothing of their own outside the browser, so pages from many people never run on it side by side. Pages that run their own code are built and run on the person's own computer, linked to the server.",
      fix: "Leave the code out: answers, polls, forms, reviews and tables need none, and a dashboard can show values the agent sends with `live_push`. To keep the code, the person runs `mostra login <server> --authoring` on their own computer and ticks the box that makes it their machine for chat apps; the agent then creates the page again, and it is built there.",
    },
  },
  MOSTRA_REMOTE_STORAGE_FULL: {
    severity: "error",
    phase: "runtime",
    title: "This page's server keeps no more for it now",
    hint: "The page keeps what was typed; ask the page's owner, or the server's operator, to make room (the message names the limit).",
    docs: {
      explanation:
        "A remote server bounds what its viewers' answers may hold (MT-08): the drafts of one hosted page (`bounds.draftBytesPerArtifact`, 256 MiB by default) and everything one hosted home's ledger holds (`bounds.ledgerBytesPerHome`, 2 GiB). Past either, a write that would keep more (a field, a signal, a submission, a run, a comment) is refused with 507 before anything is kept. Nothing already kept is lost, and the page keeps what was typed in its own journal.",
      fix: "The page's owner removes answers or pages they no longer need, or the server's operator raises the limit the message names (`bounds` in the server's configuration).",
    },
  },
  MOSTRA_REMOTE_STATE_ELSEWHERE: {
    severity: "error",
    phase: "host",
    title: "This shared state lives in another home",
    hint: "Change the shared state where it lives now: on the hosted page while the artifact is shared, in its own home after the share stopped.",
    docs: {
      explanation:
        "An artifact's shared state (its fields with `scope: \"artifact\"`) lives in one home at a time. While the artifact is shared to a Mostra server it lives in the hosted copy: `mostra state`, server code and the hosted pages change it there, and its owner's own local pages can't. When the share stops, the hosted copy hands it back to the owner's home, and from then on the hosted copy takes no shared-state change: a page still open there is told so, and nothing it sends is kept silently.",
      fix: "While shared, change the state through `mostra state set <artifact> <field> <value>` or the hosted link's page. After `mostra share stop <artifact>`, change it in the owner's home (the same command, or a local link); share the artifact again to carry it back to the server.",
    },
  },
  MOSTRA_REMOTE_STATE_NOT_CARRIED: {
    severity: "error",
    phase: "host",
    title: "The shared state couldn't be carried to the server",
    hint: "Read the message: update the server, or share with --keep-hosted-state to keep what the hosted copy already holds.",
    docs: {
      explanation:
        "`mostra share <artifact> --cloud` takes the artifact's shared state (its fields with `scope: \"artifact\"` and their revision) to the hosted copy, so every viewer and `mostra state get` see the same values before and after. When that can't happen, the share is refused and nothing changes: no empty copy starts, and the values in this home stay as they are. It happens when the server is older than this release and can't take the state, or when the hosted copy already holds newer shared state than this home, which it never handed back (a home restored from an older backup, for example).",
      fix: "Update the Mostra server, then share again. To keep the hosted copy's own state instead of this home's, share with `mostra share <artifact> --cloud --keep-hosted-state`; the hosted copy's state then comes back here when the share stops, in place of this home's.",
    },
  },
  MOSTRA_REMOTE_AUTHORING_BUSY: {
    severity: "error",
    phase: "host",
    title: "Building pages is busy right now",
    hint: "Try the same request again in a little while; nothing was lost. The server's machines for chat apps' pages are starting or busy.",
    docs: {
      explanation:
        "The server's operator runs the machines that build chat apps' pages for accounts with no computer of their own. One was starting, or all of them were busy, so the request wasn't run. Retrying is safe: authoring requests are idempotent by their page and inputs.",
      fix: "Send the same request again after the wait the diagnostic's `retryAfterMs` names (15 seconds when a machine was starting).",
    },
  },
  // gen:entries
};
