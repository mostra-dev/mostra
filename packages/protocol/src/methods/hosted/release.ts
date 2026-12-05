import * as z from "zod";
import { ArtifactId } from "../../ids.ts";
import { DocumentRevision, FieldState } from "../../interaction.ts";
import { defineMethod, type MethodDefinition } from "../../method.ts";
import { wireRegistry } from "../../wire-registry.ts";
import type { StateGetResult } from "../state/get.ts";

/** The params of `hosted/release` (INTERFACES §18.2, MT-09). */
export interface HostedReleaseParams {
  /** The hosted artifact, by its own ID. */
  readonly artifactId: string;
  /** The share's link on the hosted home, revoked in the same transaction; absent: none. */
  readonly tokenId?: string;
  /** Makes retries idempotent: a repeated `requestId` returns the recorded result (H-03). */
  readonly requestId?: string;
}

/** The result of `hosted/release`: the shared state the hosted home handed back. */
export interface HostedReleaseResult {
  /** The artifact's shared state as it stood when it was handed back: revision and fields. */
  readonly state: StateGetResult;
}

const params: z.ZodType<HostedReleaseParams> = z
  .object({
    artifactId: ArtifactId.schema,
    tokenId: z.string().min(1).max(64).exactOptional(),
    requestId: z.string().min(1).exactOptional(),
  })
  .register(wireRegistry, { id: "HostedReleaseParams" });

const result: z.ZodType<HostedReleaseResult> = z
  .object({
    state: z.object({ revision: DocumentRevision, fields: z.record(z.string(), FieldState) }),
  })
  .register(wireRegistry, { id: "HostedReleaseResult" });

/**
 * `hosted/release`: ends a hosted artifact's share on its hosted home (MT-09, #232). In one
 * transaction it revokes the share's link, reads the artifact's shared state and marks it handed
 * back, so the hosted copy takes no shared-state write until a share seeds it again
 * (`MOSTRA_REMOTE_STATE_ELSEWHERE`) and no write is lost between the read and the end. Only the
 * artifact's owner instance calls it; a repeat answers the same state.
 */
export const hostedReleaseMethod: MethodDefinition<HostedReleaseParams, HostedReleaseResult> =
  defineMethod({
    method: "hosted/release",
    direction: "client-to-instance",
    mutating: true,
    params,
    result,
  });
