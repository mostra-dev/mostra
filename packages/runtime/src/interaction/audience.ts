/**
 * Who can reach a page that takes one answer in total (MT-09, the guardrail for one-answer pages):
 * a page whose submission policy is `once` for the whole artifact closes for everyone at its first
 * answer. When a second person can reach it (the roster names two people, or two personal links
 * exist) or a public link does, the commands that made that so carry the warning
 * `MOSTRA_SUBMIT_ONCE_SHARED` in their results, and their callers (the CLI, the MCP tools) show it.
 * D38's default stays: an explicit `scope: "per-artifact"` says one answer in total is meant, and
 * silences it.
 */
import {
  type ArtifactManifest,
  type ArtifactRef,
  createDiagnostic,
  type Diagnostic,
  type SubmissionPolicy,
} from "@mostra/protocol";
import type { Ledger, LedgerDb } from "../ledger/index.ts";
import type { Log } from "../log.ts";
import type { MethodHandler } from "../protocol-server/index.ts";
import { storedPolicy } from "./policy.ts";

/** Shares anyone holding their link opens: public tunnels and remote servers. */
const PUBLIC_VIAS = ["cloudflare", "funnel", "remote"] as const;

/**
 * The warning for an artifact whose one answer in total a second person or a public link can now
 * give, else `undefined`. `homePolicy` is the home's `HomeConfig.submission`.
 */
export function oneAnswerShared(
  db: LedgerDb,
  artifactId: string,
  homePolicy: SubmissionPolicy | undefined,
): Diagnostic | undefined {
  const artifact = db.get<{
    policy_json: string | null;
    policy_chosen_json: string | null;
    latest_version_id: string | null;
  }>(
    "SELECT policy_json, policy_chosen_json, latest_version_id FROM artifact WHERE id = ?",
    artifactId,
  );
  if (!artifact) return undefined;
  const policy = storedPolicy(artifact.policy_json);
  if (policy.policy !== "once" || policy.scope !== "per-artifact") return undefined;
  // Who decided the policy (D102): the one a publish chose, the home's, then the manifest's. A
  // scope it names says one answer in total is meant.
  const manifest =
    artifact.latest_version_id === null
      ? undefined
      : db.get<{ manifest_json: string }>(
          "SELECT manifest_json FROM version WHERE id = ?",
          artifact.latest_version_id,
        );
  const asked = manifest
    ? (JSON.parse(manifest.manifest_json) as ArtifactManifest).submission
    : undefined;
  const chosen =
    artifact.policy_chosen_json === null
      ? undefined
      : (JSON.parse(artifact.policy_chosen_json) as SubmissionPolicy);
  const decided = chosen ?? homePolicy ?? asked;
  if (decided?.policy === "once" && decided.scope !== undefined) return undefined;

  const people =
    db.get<{ people: number }>(
      `SELECT COUNT(*) AS people FROM (
         SELECT viewer_id FROM roster_entry WHERE artifact_id = ?
         UNION
         SELECT viewer_id FROM token WHERE artifact_id = ? AND viewer_id IS NOT NULL
           AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
       )`,
      artifactId,
      artifactId,
      new Date().toISOString(),
    )?.people ?? 0;
  const shared = db.get<{ via: string }>(
    `SELECT via FROM share WHERE artifact_id = ? AND stopped_at IS NULL AND via IN (${PUBLIC_VIAS.map(() => "?").join(", ")}) LIMIT 1`,
    artifactId,
    ...PUBLIC_VIAS,
  );
  if (people < 2 && !shared) return undefined;
  const reach =
    people >= 2
      ? `${people} people have their own link to it`
      : "it is shared by a link anyone who has it can open";
  return createDiagnostic("MOSTRA_SUBMIT_ONCE_SHARED", {
    message: `This page takes one answer in total, and ${reach}: the first answer closes it for everyone.`,
  });
}

/** What {@link withAudienceWarnings} needs: the ledger, the home's policy, artifact references. */
export interface AudienceOptions {
  readonly ledger: Ledger;
  readonly homePolicy: () => SubmissionPolicy | undefined;
  readonly resolve: (ref: ArtifactRef) => string;
  /** Where a warning that couldn't be worked out is logged; the method's result stands. */
  readonly log?: Log;
}

/**
 * The methods after which a second person or a public link may reach a page, and the artifact
 * each one names. `view/url` counts only when it mints a link for one person.
 */
const REACHING: Record<string, (params: Record<string, unknown>) => ArtifactRef | undefined> = {
  "roster/add": (params) => params["artifact"] as ArtifactRef,
  "view/url": (params) =>
    params["viewer"] === undefined ? undefined : (params["artifact"] as ArtifactRef),
  "share/start": (params) => params["artifact"] as ArtifactRef,
  "artifact/publish": () => undefined,
};

/**
 * Adds `MOSTRA_SUBMIT_ONCE_SHARED` to the results of the methods that make a one-answer page
 * reachable by a second person or a public link (`roster/add`, `view/url` with a viewer,
 * `share/start`) and of `artifact/publish` when it already is. Every other method is unchanged.
 */
export function withAudienceWarnings(
  options: AudienceOptions,
  handlers: readonly MethodHandler[],
): MethodHandler[] {
  return handlers.map((entry) => {
    const method = entry.definition.method;
    if (!(method in REACHING)) return entry;
    return {
      definition: entry.definition,
      handle: async (params, session) => {
        const result = (await entry.handle(params, session)) as Record<string, unknown>;
        // The method has done its work: a warning that can't be worked out (an unreadable home
        // setting, a ledger read that fails) is logged, and the result goes back as it is
        // (the review of #341).
        try {
          let artifactId: string | undefined;
          if (method === "artifact/publish") {
            artifactId = result["artifactId"] as string | undefined;
          } else {
            const ref = REACHING[method]?.(params as Record<string, unknown>);
            if (ref !== undefined) artifactId = options.resolve(ref);
          }
          if (artifactId === undefined) return result;
          const id = artifactId;
          const policy = options.homePolicy();
          const warning = options.ledger.read((db) => oneAnswerShared(db, id, policy));
          if (warning === undefined) return result;
          const earlier = (result["warnings"] as readonly Diagnostic[] | undefined) ?? [];
          return { ...result, warnings: [...earlier, warning] };
        } catch (error) {
          options.log?.warn("audience.warning_failed", { method, error });
          return result;
        }
      },
    };
  });
}
