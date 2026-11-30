/**
 * The authoring methods of the host protocol (INTERFACES §6): `artifact/create`,
 * `artifact/publish`, `artifact/list`, `artifact/get`, `deps/add`, and a bundle's
 * `artifact/export` and `artifact/import` (RM-01).
 */
import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import {
  ARTIFACT_PROGRESS,
  type ArtifactExportParams,
  type ArtifactExportResult,
  type ArtifactRef,
  artifactCreateMethod,
  artifactExportMethod,
  artifactGetMethod,
  artifactImportMethod,
  artifactListMethod,
  artifactPublishMethod,
  artifactVerifyMethod,
  createDiagnostic,
  demoBuildMethod,
  depsAddMethod,
  RpcError,
  type SourceRef,
} from "@mostra/protocol";
import { handler, type MethodHandler } from "../protocol-server/index.ts";
import type { Registry } from "../registry/index.ts";
import { PAGE_CODE_ATTRIBUTE } from "./page-code.ts";
import type { Publisher } from "./publisher.ts";

/**
 * A path as bindings store it (D51): its real path, or, for a path that no longer exists, the real
 * path of its nearest existing ancestor joined with the rest.
 */
function canonical(path: string): string {
  const absolute = resolve(path);
  try {
    // The native realpath(3), as `resolveSource` uses: on a case- or normalization-insensitive
    // file system it returns the on-disk spelling the binding was stored with.
    return realpathSync.native(absolute);
  } catch {
    const parent = dirname(absolute);
    return parent === absolute ? absolute : join(canonical(parent), basename(absolute));
  }
}

/**
 * A path as an `ArtifactRef` names it: canonical, so a moved or deleted source still names its
 * artifact (INTERFACES §6).
 */
export function canonicalRef(ref: ArtifactRef): ArtifactRef {
  return "path" in ref ? { path: canonical(ref.path) } : ref;
}

/**
 * The handlers of the authoring methods. `publisher` is called on first use, so an instance
 * whose runtime lacks the warm set still starts and reports `MOSTRA_ENV_WARM_MISSING` per call.
 */
export function artifactMethods(options: {
  readonly registry: Registry;
  readonly publisher: () => Publisher;
  /** `static`, `html` and `snapshot` (D185 items 7, 8): the instance's built-in exports. */
  readonly exportFront?: (
    params: ArtifactExportParams,
    signal?: AbortSignal,
  ) => Promise<ArtifactExportResult>;
  /**
   * The artifact's default capability link (D90, D97 item 3), added to every receipt, replays
   * included. Recorded receipts never hold it: the ledger keeps no link's secret.
   */
  readonly link?: (
    artifactId: string,
  ) =>
    | { readonly url: string; readonly tokenId: string }
    | Promise<{ readonly url: string; readonly tokenId: string }>;
  /**
   * Hears every publish that succeeded, a reused version too: a publish clears the artifact's
   * parked workers (FAILURE_MODEL §2).
   */
  readonly published?: (artifactId: string) => void;
  /** `deps/add` changed an artifact's working lockfile: its `mostra dev` sessions resolve again. */
  readonly dependenciesAdded?: (artifact: SourceRef) => void;
  /** Sends a notification on a session's connection (`artifact/progress`). */
  readonly notify?: (session: number, method: string, params: Record<string, unknown>) => void;
}): MethodHandler[] {
  const { registry } = options;
  /**
   * How a session may build (MT-08): `browser` only for the owner's relayed authoring on a machine
   * an operator's key links, which sets the attribute; no client can set it.
   */
  const pageCodeOf = (session: { readonly attributes: Readonly<Record<string, unknown>> }) =>
    session.attributes[PAGE_CODE_ATTRIBUTE] === "browser" ? ("browser" as const) : ("run" as const);
  return [
    handler(artifactCreateMethod, (params, session) =>
      options.publisher().create(params, pageCodeOf(session)),
    ),
    handler(artifactPublishMethod, async (params, session) => {
      const receipt = await options.publisher().publish(params, pageCodeOf(session));
      options.published?.(receipt.artifactId);
      return options.link ? { ...receipt, ...(await options.link(receipt.artifactId)) } : receipt;
    }),
    handler(depsAddMethod, async (params) => {
      const added = await options.publisher().addDependencies(params);
      options.dependenciesAdded?.(params.artifact);
      return added;
    }),
    handler(artifactVerifyMethod, (params, session) => {
      const token = params.progressToken;
      // Progress only to a client that asked for it and accepts the notification (D84).
      const progress =
        token !== undefined && session.notifications.has(ARTIFACT_PROGRESS) && options.notify
          ? (stage: string) =>
              options.notify?.(session.id, ARTIFACT_PROGRESS, { progressToken: token, stage })
          : undefined;
      return options.publisher().verify(params, progress, pageCodeOf(session));
    }),
    handler(artifactExportMethod, (params, session) => {
      const canonical = { ...params, artifact: canonicalRef(params.artifact) };
      if (params.as === "bundle") return options.publisher().exportBundle(canonical);
      if (!options.exportFront) {
        throw new RpcError(
          createDiagnostic("MOSTRA_HOST_METHOD_UNKNOWN", {
            message: `This instance doesn't write ${params.as} exports.`,
          }),
        );
      }
      return options.exportFront(canonical, session.signal);
    }),
    // A client that goes away (Ctrl-C) ends the builds it started (review of WP-24, finding 10).
    handler(demoBuildMethod, (params, session) =>
      options.publisher().buildDemos(params, session.signal),
    ),
    handler(artifactImportMethod, async (params) => {
      const receipt = await options.publisher().importBundle(params);
      options.published?.(receipt.artifactId);
      return options.link ? { ...receipt, ...(await options.link(receipt.artifactId)) } : receipt;
    }),
    handler(artifactListMethod, (params) => ({ artifacts: registry.list(params.filter ?? {}) })),
    handler(artifactGetMethod, (params) => {
      return registry.get(canonicalRef(params.artifact));
    }),
  ];
}
