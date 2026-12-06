/**
 * Diagnostic codes of the ARTIFACT area.
 */
import type { AreaCatalog } from "../spec.ts";

/** The codes of the ARTIFACT area, in the order they were added. */
export const artifactDiagnosticCodes = [
  "MOSTRA_ARTIFACT_NOT_FOUND",
  "MOSTRA_ARTIFACT_SOURCE_MISSING",
  "MOSTRA_ARTIFACT_SOURCE_UNREADABLE",
  "MOSTRA_ARTIFACT_NO_ENTRY",
  "MOSTRA_ARTIFACT_ENTRY_AMBIGUOUS",
  "MOSTRA_ARTIFACT_NO_PAGE",
  "MOSTRA_ARTIFACT_DIR_NOT_EMPTY",
  "MOSTRA_ARTIFACT_TEMPLATE_UNKNOWN",
  "MOSTRA_ARTIFACT_VERSION_NOT_FOUND",
  "MOSTRA_ARTIFACT_VERSION_COLLECTED",
  "MOSTRA_ARTIFACT_PATH_INVALID",
  "MOSTRA_ARTIFACT_PATCH_REJECTED",
  "MOSTRA_ARTIFACT_ID_DROPPED",
  "MOSTRA_ARTIFACT_BUNDLE_INVALID",
  "MOSTRA_ARTIFACT_EXISTS",
  // gen:codes
] as const;

/** The codes of the ARTIFACT area. */
export type ArtifactDiagnosticCode = (typeof artifactDiagnosticCodes)[number];

/** The ARTIFACT area's catalog entries. */
export const artifactDiagnostics: AreaCatalog<ArtifactDiagnosticCode> = {
  MOSTRA_ARTIFACT_NOT_FOUND: {
    severity: "error",
    phase: "host",
    title: "Artifact not found",
    hint: "Check the artifact ID or source path, or list the home's artifacts with `mostra list`.",
    docs: {
      explanation:
        "The artifact named by an ID or a source path doesn't exist in this home: the ID was never published here, or the path was never published.",
      fix: "Use an ID or path from `mostra list`. A source that was never published becomes an artifact at its first `mostra publish`. A host that uses its own home sees only the artifacts published there.",
    },
  },
  MOSTRA_ARTIFACT_SOURCE_MISSING: {
    severity: "error",
    phase: "publish",
    title: "Artifact source missing",
    hint: "Publish from the artifact's source path, or restore the directory the message names.",
    docs: {
      explanation:
        "Publishing needs the artifact's source files. The path given, or the path the artifact was last published from, doesn't exist. Versions already published stay readable, because Mostra keeps a snapshot of their source in the home.",
      fix: "Pass the path where the source lives now. Its manifest `id`, if it has one, keeps the artifact identity at the new path.",
    },
  },
  MOSTRA_ARTIFACT_SOURCE_UNREADABLE: {
    severity: "error",
    phase: "publish",
    title: "Artifact source can't be read",
    hint: "Fix the file or directory the message names so your user can read it, then publish again.",
    docs: {
      explanation:
        "Mostra couldn't read a file of the artifact's source: permissions, a file that disappeared while it was copied, or two names that are the same after Unicode normalization. Nothing was published.",
      fix: "Make the named file readable, rename one of two clashing names, or exclude the file with `.mostraignore` in the artifact's root.",
    },
  },
  MOSTRA_ARTIFACT_NO_ENTRY: {
    severity: "error",
    phase: "manifest",
    title: "No entry file",
    hint: "Add `index.tsx` or `index.mdx` to the directory, or publish a single `.tsx` or `.mdx` file.",
    docs: {
      explanation:
        "An artifact is a single `.tsx`, `.jsx` or `.mdx` file, or a directory whose entry is `index.tsx`, `index.jsx` or `index.mdx`. The source given is neither.",
      fix: 'Create the entry: its default export is the page, and its manifest is `export const artifact = defineArtifact({ title: "..." })` (or frontmatter in MDX). For a single page, publish the file itself.',
    },
  },
  MOSTRA_ARTIFACT_ENTRY_AMBIGUOUS: {
    severity: "error",
    phase: "manifest",
    title: "More than one entry file",
    hint: "Keep one entry file in the directory and rename or remove the others.",
    docs: {
      explanation:
        "A directory artifact has exactly one entry, and this directory has more than one of `index.tsx`, `index.jsx` and `index.mdx`, so Mostra can't tell which one is the page.",
      fix: "Keep the entry you mean and rename the others, for example into `components/`.",
    },
  },
  MOSTRA_ARTIFACT_NO_PAGE: {
    severity: "error",
    phase: "manifest",
    title: "Entry has no page",
    hint: "Export the page component as the entry's default export, or add a `pages/` folder.",
    docs: {
      explanation:
        "The entry has no default export and the artifact has no `pages/` folder, so there is nothing to render. With `pages/`, each file there is a route and the entry's default export, when present, is the layout around them.",
      fix: "Add `export default function Page() { ... }` to the entry, or move pages into `pages/index.tsx`, `pages/settings.tsx` and so on.",
    },
  },
  MOSTRA_ARTIFACT_DIR_NOT_EMPTY: {
    severity: "error",
    phase: "host",
    title: "Directory isn't empty",
    hint: "Choose a new or empty directory for the artifact.",
    docs: {
      explanation:
        "Creating an artifact writes its entry into a directory, and the directory given already has files. Mostra never overwrites them.",
      fix: "Pass a path that doesn't exist yet or an empty directory. To make existing files an artifact, add the entry yourself and publish.",
    },
  },
  MOSTRA_ARTIFACT_TEMPLATE_UNKNOWN: {
    severity: "error",
    phase: "host",
    title: "Unknown template",
    hint: "Use one of this release's templates (`mostra docs templates` lists them), or create the artifact without one.",
    docs: {
      explanation:
        "The template named isn't one this runtime provides. Without a template, Mostra writes a minimal entry with a generated artifact ID.",
      fix: "Use one of the templates `mostra docs templates` lists, or leave the template out.",
    },
  },
  MOSTRA_ARTIFACT_VERSION_NOT_FOUND: {
    severity: "error",
    phase: "host",
    title: "No such version",
    hint: "Name a version the artifact has (`artifact/get` lists them), or leave the version out for the latest.",
    docs: {
      explanation:
        "The request named a version number or version ID that this artifact never published in this home. Viewers only ever open published versions (D09), so there is nothing to show.",
      fix: "List the artifact's versions with `artifact/get` and pick one, or omit the version to open the latest. A link to `/a/<artifactId>/v/<number>` needs a number from that list.",
    },
  },
  MOSTRA_ARTIFACT_VERSION_COLLECTED: {
    severity: "error",
    phase: "host",
    title: "Version collected",
    hint: "Open the artifact's latest version, or publish this version's source again to restore its files.",
    docs: {
      explanation:
        "`mostra gc` removed this version's files because nothing referenced it (D140). Its ID and number stay in the ledger forever, so history and events still name it, but it can't be opened or linked.",
      fix: "Open a version that still exists (`artifact/get` marks collected ones), or publish the exact source of this version again: publish restores its files under the same ID and number.",
    },
  },
  MOSTRA_ARTIFACT_PATH_INVALID: {
    severity: "error",
    phase: "host",
    title: "File path outside the artifact",
    hint: "Name the file by a relative path inside the artifact's directory, such as `index.tsx` or `components/chart.tsx`.",
    docs: {
      explanation:
        "`artifact_write` and `artifact_patch` change an artifact's own files, which live in its directory. A path that is absolute, climbs out with `..`, names the directory itself or passes through a link to somewhere else names no file of the artifact, so nothing is written.",
      fix: "Give each file's path relative to the artifact's directory, with `/` between folders. To write elsewhere, use your own file tools.",
    },
  },
  MOSTRA_ARTIFACT_PATCH_REJECTED: {
    severity: "error",
    phase: "host",
    title: "Patch doesn't apply",
    hint: "Read the file again and send edits whose `old` text appears in it exactly once, or a diff made against its current content.",
    docs: {
      explanation:
        "An `artifact_patch` changes a file only when every edit applies: each `old` text must appear exactly once in the file as it is now, and each hunk of a unified diff must match its lines. When one doesn't, nothing is written, and the message lists each edit or hunk that didn't apply and why (not found, found more than once, the file is missing).",
      fix: "Use a longer `old` text that appears only once, fix the hunk's context lines, or write the whole file with `artifact_write`.",
    },
  },
  MOSTRA_ARTIFACT_ID_DROPPED: {
    severity: "warning",
    phase: "host",
    title: "Manifest id removed",
    hint: 'Put the `id: "art_…"` line back into the entry\'s `defineArtifact` (or its frontmatter), or the next publish gives the artifact a new ID.',
    docs: {
      explanation:
        "A write replaced the artifact's entry (`index.tsx`, `index.jsx` or `index.mdx`) with text that no longer names the artifact ID its manifest held. Mostra wrote it as asked. An artifact without an `id` is bound to its source path at its first publish, so a page that was never published gets a new ID there, and one that was published keeps its ID only while its path stays the same: links, waits and results named by the old ID then don't find it.",
      fix: 'Add the `id` back, exactly as it was (`id: "art_01…"` in `defineArtifact`, or `id:` in the MDX frontmatter), with `artifact_patch` or `artifact_write`.',
    },
  },
  MOSTRA_ARTIFACT_BUNDLE_INVALID: {
    severity: "error",
    phase: "host",
    title: "Not a bundle this version can import",
    hint: "Export the bundle again with `mostra export <artifact> --as bundle`, and import the files it wrote unchanged.",
    docs: {
      explanation:
        "Importing a bundle checks it before it keeps anything: its `mostra-bundle.json`, that its version ID is the one its artifact ID and digests give, and that its builds and source snapshot have the digests it records. This bundle failed one of those checks, so a file was changed, lost or added after it was exported, or it isn't a bundle Mostra wrote.",
      fix: "Export the version again from the home that published it, and copy the bundle's directory or archive whole.",
    },
  },
  MOSTRA_ARTIFACT_EXISTS: {
    severity: "error",
    phase: "runtime",
    title: "This home already has an artifact with the bundle's ID",
    hint: "If the bundle is a version of that artifact you mean to add, run it again with --into-existing; otherwise this bundle isn't that artifact's.",
    docs: {
      explanation:
        "A bundle carries its artifact's ID. Running one whose artifact this home already has would add the bundle's version to that artifact, beside its answers, its shared state and the links people hold, and push it wherever the artifact is shared. Mostra adds it only when you say so.",
      fix: "Run the bundle again with `mostra run <bundle> --into-existing` (`intoExisting: true`) if it is a version of that artifact you trust. A bundle from someone else that claims one of your artifacts' IDs is not that artifact: leave it.",
    },
  },
  // gen:entries
};
