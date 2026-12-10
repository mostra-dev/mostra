/**
 * What the shell's trusted controls, version banner and receipt say to a person (WP-07). Every
 * viewer-facing sentence of these features lives here, so it is reviewed in one place (IN-13:
 * Mirza reviews the wording) and kept plain: short words, no jargon.
 */

/** The rail's save state (D47). */
export const SAVE_WORDS: Readonly<
  Record<"saved" | "saving" | "offline" | "conflict" | "connecting", string>
> = {
  connecting: "Connecting…",
  saved: "Saved",
  saving: "Saving…",
  offline: "Not saved yet: offline",
  conflict: "Changed elsewhere",
};

/**
 * When the page's browser store didn't open within its bound, or can't be used (MT-09, #222):
 * answers still reach the page as they are saved, but nothing keeps an unsent one on this device.
 */
export const JOURNAL_WORDS = {
  memory: "This browser isn't keeping your answers on this device.",
  memoryDetail:
    "They're saved as you go: stay online until it says Draft saved before you close or reload.",
} as const;

/** The mark of a `mostra dev` preview (D140 item 12), shown as long as the view lasts. */
export const DEV_WORDS = {
  preview: "Development preview, not published",
} as const;

/** What the shell says when the view's server code keeps crashing (WP-08, FAILURE_MODEL §2). */
export const SERVER_WORDS = {
  parked: "This artifact's server code keeps crashing.",
  parkedDetail: "Its buttons and live data won't work until a fixed version is published.",
} as const;

/**
 * The status beside Submit (D171 item 7): a shape and a colour for each state, these words for
 * screen readers and on hover, and on a phone beside the shape.
 */
export const STATUS_WORDS: Readonly<
  Record<
    | "saved"
    | "saving"
    | "offline"
    | "conflict"
    | "connecting"
    | "sent"
    | "submitted"
    | "pending"
    | "delivered"
    | "undeliverable",
    string
  >
> = {
  ...SAVE_WORDS,
  saved: "Draft saved",
  /** On a hosted link a respondent learns only this, once the hosted home has the answer (D165). */
  sent: "Your answer was sent.",
  // Where the submission stands (IN-13, D47): durable in Mostra, then each host's delivery.
  submitted: "Submitted",
  pending: "Pending delivery",
  delivered: "Delivered",
  undeliverable: "Undeliverable",
};

/** The chrome's own controls: folding it away, light or dark, the viewer's choices on a phone. */
export const CHROME_WORDS = {
  fold: "Hide the bar",
  unfold: "Show the bar",
  toDark: "Switch to dark",
  toLight: "Switch to light",
  viewer: "Your name and sign-in",
  closeViewer: "Close",
} as const;

/** The trusted controls' fixed words. */
export const CONTROL_WORDS = {
  submit: "Submit",
  submitted: "Submitted",
  submitting: "Submitting…",
  choose: (label: string): string => `Choose ${label}`,
  chosen: (label: string): string => `Chosen: ${label}`,
  confirm: "Submit",
  cancel: "Cancel",
  /** The caption of words a page asked the shell to show, set apart from the shell's own (MT-08). */
  fromPage: "From the page",
} as const;

/** Why the trusted Submit didn't go through, in plain words. */
export function submitProblem(code: string): string {
  switch (code) {
    case "MOSTRA_SUBMIT_REVISION_MOVED":
      return "Your answers changed while you submitted. Check them, then submit again.";
    case "MOSTRA_SUBMIT_ALREADY":
      return "This was already submitted.";
    case "MOSTRA_SUBMIT_POLICY_NONE":
      return "This artifact doesn't take submissions.";
    case "MOSTRA_SUBMIT_CHANNEL_DENIED":
      return "This host doesn't take submissions from here.";
    case "MOSTRA_HYGIENE_TOKEN_REVOKED":
      return "This link was revoked or has expired. Your answers are kept in this browser.";
    case "MOSTRA_HYGIENE_SCOPE_DENIED":
      return "This link can view but not submit.";
    case "NOT_READY":
      return "The page is still loading. Submit again in a moment.";
    case "NO_ANSWER":
      return "The page didn't confirm your answers are saved. Nothing was submitted; try again.";
    case "UNSAVED":
      return "Some answers aren't saved yet. Submit again when the page is back online.";
    case "NETWORK":
      return "Mostra can't be reached right now. Nothing was submitted; try again.";
    // A hosted page's refusals, each keeping the draft (D165 items 13, 14; INTERFACES §18.4).
    case "MOSTRA_REMOTE_RATE_LIMITED":
      return HOSTED_WORDS.tryAgain;
    case "MOSTRA_REMOTE_LIMIT_REACHED":
    case "MOSTRA_REMOTE_OPERATOR_UNAVAILABLE":
      return HOSTED_WORDS.notAccepting;
    case "MOSTRA_REMOTE_SIGN_IN_REQUIRED":
      return HOSTED_WORDS.signInToAnswer;
    case "MOSTRA_SUBMIT_PAUSED":
      return `${HOSTED_WORDS.paused} ${HOSTED_WORDS.pausedDetail}`;
    default:
      return "The submission didn't go through. Try again.";
  }
}

/** The blockers' heading and one line per field. */
export const BLOCKER_WORDS = {
  heading: (count: number): string =>
    count === 1 ? "One answer needs attention" : `${String(count)} answers need attention`,
  reason: (reason: "required" | "invalid" | "conflict"): string =>
    reason === "required"
      ? "needs an answer"
      : reason === "invalid"
        ? "isn't valid yet"
        : "was changed elsewhere: keep yours or take theirs",
  /** After the first ones the panel lists (MT-08): how many more need attention. */
  more: (count: number): string => (count === 1 ? "and one more" : `and ${String(count)} more`),
} as const;

/**
 * What the status beside Submit tells about a submission once asked (IN-13, D175 item 12): each
 * host's delivery, and a stale view's note. The rest the indicator's own words say.
 */
export const DELIVERY_WORDS = {
  details: "Where your answer stands",
  deliveredTo: (host: string): string => `Delivered to ${host}`,
  pendingTo: (host: string): string => `Pending delivery to ${host}: Mostra will retry.`,
  undeliverableTo: (host: string, reason?: string): string =>
    host +
    " couldn't take it" +
    (reason !== undefined && reason !== "undeliverable" ? ` (${reason})` : "") +
    ".",
  stale: (latest: number): string =>
    `A newer version (${String(latest)}) existed when you submitted.`,
} as const;

/** The version banner (VR-04, D42, D63). */
export const BANNER_WORDS = {
  available: (version: number): string => `Version ${String(version)} is available.`,
  orphans: (count: number): string =>
    count === 1
      ? "1 of your answers isn't in it; it stays here, read-only, and is still sent."
      : String(count) +
        " of your answers aren't in it; they stay here, read-only, and are still sent.",
  switch: "Switch",
  follow: "Always follow this artifact",
  following: "Following: new versions open by themselves",
  unfollow: "Stop following",
  later: "Later",
  heldUnsaved: "Not switched yet: some answers aren't saved.",
  heldOrphans: "Not switched by itself: some answers wouldn't carry over.",
  movedByOtherTab:
    "Another tab of this artifact keeps opening a different version. Close one of them, then reload this page.",
} as const;

/** The artifact's frame (D157). */
export const FRAME_WORDS = {
  unreachable: "This page didn't load. Reload this page to try again.",
  /** Worker mode's bootstrap couldn't start the frame's session (D70, FAILURE_MODEL §8). */
  frameSession:
    "This browser didn't let the page start here: it needs service workers, which private windows and some settings turn off. Open the link in a normal window, or ask for a tailnet or Funnel link.",
} as const;

/** The page while it opens (#289): shown over the frame until the page says it is ready. */
export const LOADING_WORDS = {
  page: "Opening the page…",
} as const;

/** The "Not carried over" panel (D42). */
export const ORPHAN_WORDS = {
  title: "Not carried over",
  intro: "These answers came from an earlier version. They are kept and sent with your submission.",
  from: (version: number): string => `From version ${String(version)}`,
  copy: "Copy",
  copied: "Copied",
  show: (count: number): string =>
    count === 1 ? "1 answer not carried over" : `${String(count)} answers not carried over`,
  hide: "Hide",
} as const;

/**
 * The hosted shell's trusted chrome (D161, ARCHITECTURE §15.8): drafts for Mirza's review with
 * the package's prose (D149). Every name and reason a tenant or an operator supplies is shown as
 * text beside these, never as markup.
 */
export const HOSTED_WORDS = {
  /**
   * The sender line: whose page this is, and what their sign-in's provider verified (MT-08): a
   * handle beside the mark, a provider that names none without it, never the display name.
   */
  sentBy: (name: string): string => `Sent by ${name}`,
  senderSignedInAs: (provider: string, handle: string): string =>
    `signed in with ${provider} as @${handle}`,
  senderSignedInWith: (provider: string): string => `signed in with ${provider}`,
  unverified: "name not verified",
  /** The footer, on every hosted page. */
  passwords: "Never enter passwords on this page.",
  /** The report control. */
  report: "Report",
  reportTitle: "Report this page",
  reportIntro: "Tell the people who run this server what's wrong with this page.",
  reportReasons: {
    phishing: "It asks for passwords or payment details",
    abuse: "It's abusive or harmful",
    spam: "It's spam",
    other: "Something else",
  } as Readonly<Record<string, string>>,
  reportDetail: "More detail (optional)",
  reportSend: "Send report",
  reportCancel: "Cancel",
  reportSent: "Thanks. The report was sent.",
  reportFailed: "The report couldn't be sent. Try again shortly.",
  /** The viewer. */
  signIn: "Sign in",
  signedInAs: (name: string): string => `Signed in as ${name}`,
  signedIn: "Signed in as ",
  anonymous: "Not signed in",
  giveName: "Add your name",
  changeName: "Change name",
  saveName: "Save",
  cancelName: "Cancel",
  nameHint: "Shown to the person who sent this page, as not verified.",
  namedUnverified: (name: string): string => `${name} (not verified)`,
  signInFailed: "Sign-in didn't finish. Open the page again and try once more.",
  /** Signing out of this page (MT-06): it goes back to answering without a name. */
  signOut: "Sign out",
  signOutFailed: "Signing out didn't finish. Try once more.",
  signingIn: "Signing you in…",
  /** The shell couldn't store its session (a sibling page filled the site's storage). */
  storageFull:
    "This browser couldn't save your place on this page. If you reload it, open the link you were given again.",
  /** A page an operator paused, or that its owner paused. */
  paused: "This page is paused.",
  pausedDetail: "You can look at it, but it takes no answers right now. What you typed is kept.",
  /** The caption of the reason a page's owner gave for pausing it, set apart from the shell's words (MT-08). */
  fromOwner: "From the page's owner",
  /** The interstitial an operator's policy may put before a page. */
  interstitialTitle: "Before you open this page",
  interstitialDetail:
    "Someone sent you this page. Don't enter passwords or payment details unless you trust them.",
  interstitialContinue: "Open the page",
  /** The made-with mark on pages on free terms (D171 item 5). */
  madeWith: "Make pages like this",
  madeWithPrefix: "Made with ",
  /** A submission refused for a limit: try again shortly, the draft kept (RM-08). */
  tryAgain: "Too many answers at once. Try again shortly; what you typed is kept.",
  notAccepting: "This page isn't accepting answers right now. What you typed is kept.",
  signInToAnswer: "Sign in to answer this page.",
} as const;

/**
 * The review overlay (WP-20, RV-01 to RV-04, CO-06): comments pinned to the page, their threads,
 * mentions and crops. Drafts for Mirza's review with the package's prose (D149).
 */
export const REVIEW_WORDS = {
  comment: "Comment",
  /** In comment mode, on a computer and on a touch screen (Mirza's review: say what to do). */
  pointHint: "Click what you want to comment on.",
  pointHintTouch: "Tap what you want to comment on.",
  /** The comment button while commenting: leaves the mode. */
  stopCommenting: "Cancel",
  /** Beside words the viewer selected on the page. */
  commentSelection: "Comment",
  /** On a phone, the peeking panel's way to its threads (Mirza's review). */
  showComments: (count: number): string =>
    count === 1 ? "Show the comment" : `Show the ${String(count)} comments`,
  countLabel: (count: number): string =>
    count === 1 ? "1 open comment" : `${String(count)} open comments`,
  title: "Comments",
  intro:
    "Pin a comment to anything on the page, or select words on it and comment on them. Comments are sent with your answers.",
  closed: "Your answers were submitted, so comments here can be read but not added.",
  empty: "No comments yet.",
  wholePage: "Comment on the whole page",
  thePage: "The whole page",
  aPoint: "A place on the page",
  placeholder: "Write a comment. Type @ to mention someone.",
  replyPlaceholder: "Write a reply",
  post: "Comment",
  reply: "Reply",
  cancel: "Cancel",
  resolve: "Resolve",
  reopen: "Reopen",
  show: (number: number): string => `Show comment ${String(number)} on the page`,
  closePanel: "Close comments",
  you: "You",
  someone: "Someone",
  unverified: "name not verified",
  mention: "People you can mention",
  resolvedBy: (name: string): string => `Resolved by ${name}`,
  resolvedCount: (count: number): string =>
    count === 1 ? "1 resolved comment" : `${String(count)} resolved comments`,
  pinLabel: (number: number, author: string | undefined, text: string): string =>
    `Comment ${String(number)}${author ? ` by ${author}` : ""}: ${text.length > 80 ? `${text.slice(0, 79)}…` : text}`,
  capturing: "Taking a picture of this place…",
  cropFailed: "No picture of this place could be taken; the comment still says where it is.",
  /** Another viewer's crop shows their own answers (WP-20's review, finding 2). */
  cropWithheld: "Only its writer and the page's owner see this picture.",
  cropAlt: (label: string | undefined): string =>
    label ? `The place this comment points at: ${label}` : "The place this comment points at",
  otherPage: (page: string): string => `On ${page}`,
  /**
   * A comment whose place the page doesn't find, with no tab or section to show (MT-12, D194
   * item 2): its words changed, or it was made before 0.24.0 and its place can't be told apart.
   */
  notFound: (picture: boolean): string =>
    picture
      ? "Its place wasn't found on this version of the page; the picture shows where it was."
      : "Its place wasn't found on this version of the page.",
  /**
   * Where a comment's place is when it was made inside a tab or another part of the page that can
   * be hidden (MT-09, #250): showing the comment shows that part again.
   */
  inContext: (context: { readonly kind: string; readonly label: string }): string =>
    context.label === ""
      ? "In a part of the page that can be hidden"
      : context.kind === "tab"
        ? `In the tab \u201c${context.label}\u201d`
        : `In \u201c${context.label}\u201d`,
  failed: "The comment couldn't be saved. Try again.",
  mentionUnknown: "Someone you mentioned can't be mentioned on this page.",
} as const;
