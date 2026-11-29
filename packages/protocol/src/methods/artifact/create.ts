import * as z from "zod";
import { AbsolutePath } from "../../artifact.ts";
import { ArtifactId } from "../../ids.ts";
import { defineMethod, type MethodDefinition } from "../../method.ts";
import { wireRegistry } from "../../wire-registry.ts";

/**
 * The templates `artifact/create` starts from (AU-06, D187, M114), in the order the CLI, the docs and
 * the gallery list them: the ones that put the most people on one page first, then the rest.
 */
export const ARTIFACT_TEMPLATES: readonly [
  "date-poll",
  "panel",
  "proposal",
  "questionnaire",
  "review",
  "inbox",
  "dashboard",
  "tasks",
  "demo",
  "custom",
] = [
  "date-poll",
  "panel",
  "proposal",
  "questionnaire",
  "review",
  "inbox",
  "dashboard",
  "tasks",
  "demo",
  "custom",
];

/** One template's name. */
export type ArtifactTemplate = (typeof ARTIFACT_TEMPLATES)[number];

/** The params of `artifact/create` (INTERFACES §6). */
export interface ArtifactCreateParams {
  /** The new artifact's directory, absolute. It must not exist yet, or be empty. */
  readonly dir: string;
  /**
   * A template to start from, one of {@link ARTIFACT_TEMPLATES}; none writes a minimal entry. Any
   * other name is `MOSTRA_ARTIFACT_TEMPLATE_UNKNOWN`.
   */
  readonly template?: string;
  /** The artifact's title. Default: the template's own, or without a template the directory's name. */
  readonly title?: string;
  /** Makes retries idempotent: a repeated `requestId` returns the recorded result (H-03). */
  readonly requestId?: string;
}

/** The result of `artifact/create`. */
export interface ArtifactCreateResult {
  /** The generated artifact ID, written into the entry's manifest. */
  readonly artifactId: string;
  /** The artifact's directory (its real path). */
  readonly dir: string;
  /** The files written, relative to `dir`. */
  readonly files: readonly string[];
}

const params: z.ZodType<ArtifactCreateParams> = z
  .object({
    dir: AbsolutePath,
    template: z.string().min(1).exactOptional(),
    title: z.string().min(1).exactOptional(),
    requestId: z.string().min(1).exactOptional(),
  })
  .register(wireRegistry, { id: "ArtifactCreateParams" });

const result: z.ZodType<ArtifactCreateResult> = z
  .object({
    artifactId: ArtifactId.schema,
    dir: z.string(),
    files: z.array(z.string()).readonly(),
  })
  .register(wireRegistry, { id: "ArtifactCreateResult" });

/**
 * `artifact/create`: writes a new artifact's entry, with a generated artifact ID in its manifest, into
 * an empty directory. The artifact appears in `artifact/list` once it is published.
 */
export const artifactCreateMethod: MethodDefinition<ArtifactCreateParams, ArtifactCreateResult> =
  defineMethod({
    method: "artifact/create",
    direction: "client-to-instance",
    mutating: true,
    params,
    result,
  });
