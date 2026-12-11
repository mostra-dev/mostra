/**
 * The people behind a page's public links (#394, D194 item 4): who a link acted for, which ended
 * link a new share continues, and whose comments and unsent answers a new share would leave out of
 * sight. A public link minted for nobody acts as whoever opens it (D158 item 2), a person of its
 * own; a restart ends a quick tunnel's address, and without this a new link was a stranger to that
 * person's comments and drafts, which were all still kept.
 */
import type { LedgerDb } from "../ledger/index.ts";

/** Public shares this instance drives through a tunnel: anyone holding their link opens them. */
const PUBLIC_VIAS = ["cloudflare", "funnel"] as const;
const PUBLIC = `via IN (${PUBLIC_VIAS.map((via) => `'${via}'`).join(", ")})`;

/** A share's link through its rotations: the token that serves it now. */
export type CurrentToken = (tokenId: string) => string;

interface ShareRow {
  readonly id: string;
  readonly token_id: string;
  readonly plan_json: string;
  readonly started_at: string;
  readonly stopped_at: string | null;
  readonly stop_reason: string | null;
  readonly expires_at: string | null;
}

/** Whether a public share's via is one whose link names no one unless asked. */
export function publicVia(via: string): boolean {
  return (PUBLIC_VIAS as readonly string[]).includes(via);
}

/**
 * The person a link acted for: the one it was minted for, else whoever opened it (its own
 * visitor). None when it named no one and no one opened it, and none when several people opened
 * it (a host's identity port names each opener): a link is a bearer token, and continuing one of
 * several people would show them another's comments and unsent answers.
 */
export function personOf(db: LedgerDb, tokenId: string): string | undefined {
  const minted = db.get<{ viewer_id: string | null }>(
    "SELECT viewer_id FROM token WHERE id = ?",
    tokenId,
  )?.viewer_id;
  if (minted) return minted;
  const openers = db.all<{ viewer_id: string }>(
    "SELECT DISTINCT viewer_id FROM view WHERE token_id = ? LIMIT 2",
    tokenId,
  );
  return openers.length === 1 ? openers[0]?.viewer_id : undefined;
}

/**
 * The ended public link a new public share of the page continues, by default: the page's most
 * recent public link, ended by a restart or its tunnel (never by its owner, its lifetime or a
 * revocation), its own lifetime not over, the only such link of the page with no public link made
 * since, and opened by someone. Otherwise none, and the new share is a new person.
 */
export function continuable(
  db: LedgerDb,
  artifactId: string,
  now: number,
  current: CurrentToken,
): { readonly shareId: string; readonly viewerId: string; readonly reason: string } | undefined {
  const shares = db.all<ShareRow>(
    `SELECT id, token_id, plan_json, started_at, stopped_at, stop_reason, expires_at FROM share
       WHERE artifact_id = ? AND ${PUBLIC} ORDER BY started_at DESC, id DESC`,
    artifactId,
  );
  const latest = shares[0];
  if (!latest) return undefined;
  // A link a restart set up again is continued already: by the share that names it in its plan,
  // recorded before it stopped. Only the last of such a line can wait to be continued.
  const continued = new Set(
    shares
      .map((share) => (JSON.parse(share.plan_json) as { continues?: string }).continues)
      .filter((id): id is string => id !== undefined),
  );
  const waiting = shares.filter(
    (share) =>
      !continued.has(share.id) &&
      share.stopped_at !== null &&
      (share.stop_reason === "restart" || share.stop_reason === "tunnel") &&
      (share.expires_at === null || Date.parse(share.expires_at) > now) &&
      !shares.some((other) => other.started_at > (share.stopped_at as string)),
  );
  if (waiting.length !== 1 || waiting[0]?.id !== latest.id) return undefined;
  const token = current(latest.token_id);
  const opened = db.get<{ one: number }>(
    "SELECT 1 AS one FROM view WHERE token_id = ? LIMIT 1",
    token,
  );
  const viewerId = opened ? personOf(db, token) : undefined;
  return viewerId === undefined
    ? undefined
    : { shareId: latest.id, viewerId, reason: latest.stop_reason as string };
}

/** A person whose comments or unsent answers a new link would leave out of sight. */
export interface HiddenPerson {
  /** The reference `--viewer` takes to act as them again: `link:<token id>`, or their own. */
  readonly ref: string;
  readonly comments: number;
  readonly unsent: boolean;
}

/**
 * The people of the page's ended public links who no live link of the page acts for, and who have
 * comments or unsent answers on it: a new link without `--viewer` won't show them theirs.
 */
export function hiddenPeople(
  db: LedgerDb,
  artifactId: string,
  now: number,
  current: CurrentToken,
): HiddenPerson[] {
  const ended = db.all<{ token_id: string }>(
    `SELECT token_id FROM share WHERE artifact_id = ? AND ${PUBLIC} AND stopped_at IS NOT NULL
       ORDER BY started_at`,
    artifactId,
  );
  const live = new Set(
    db
      .all<{ id: string; viewer_id: string | null }>(
        `SELECT id, viewer_id FROM token WHERE artifact_id = ? AND revoked_at IS NULL
           AND (expires_at IS NULL OR expires_at > ?)`,
        artifactId,
        new Date(now).toISOString(),
      )
      .map((token) => token.viewer_id ?? personOf(db, token.id))
      .filter((viewer): viewer is string => viewer !== undefined),
  );
  const people: HiddenPerson[] = [];
  const seen = new Set<string>();
  for (const { token_id } of ended) {
    const person = personOf(db, current(token_id));
    if (person === undefined || live.has(person) || seen.has(person)) continue;
    seen.add(person);
    const viewer = db.get<{ kind: string; external_ref: string }>(
      "SELECT kind, external_ref FROM viewer WHERE id = ?",
      person,
    );
    // Only a person `--viewer` can name again: one a link was minted for, or a link's own visitor.
    if (viewer?.kind !== "token") continue;
    const comments =
      db.get<{ count: number }>(
        `SELECT COUNT(*) AS count FROM comment JOIN thread ON thread.id = comment.thread_id
           WHERE thread.artifact_id = ? AND comment.author_viewer_id = ?`,
        artifactId,
        person,
      )?.count ?? 0;
    const draft = db.get<{ revision: number; fields: number; sent: number | null }>(
      `SELECT document.revision AS revision,
         (SELECT COUNT(*) FROM field WHERE field.document_id = document.id AND field.deleted = 0)
           AS fields,
         (SELECT MAX(draft_revision) FROM submission WHERE submission.draft_document_id = document.id
           AND submission.epoch = document.epoch) AS sent
       FROM document WHERE artifact_id = ? AND scope = 'viewer' AND viewer_id = ?`,
      artifactId,
      person,
    );
    const unsent =
      draft !== undefined &&
      draft.fields > 0 &&
      (draft.sent === null || draft.revision > draft.sent);
    if (comments > 0 || unsent) people.push({ ref: viewer.external_ref, comments, unsent });
  }
  return people;
}
