#!/usr/bin/env node
/**
 * Deploys the built docs site to its Cloudflare Worker (AX-07, D187): the static build as the
 * Worker's assets, through Cloudflare's direct-upload API, and `apps/docs/worker/index.ts`, its
 * types stripped by Node.js, as the script that runs before them. Node.js built-ins only, so the
 * job that holds the deploy token installs and runs nothing else (D187 item 3, as the plugin's
 * publish job, D162 item 6).
 *
 *   node apps/docs/scripts/deploy.ts --dist apps/docs/dist --worker mostra-docs
 *   node apps/docs/scripts/deploy.ts --dist apps/docs/dist --worker mostra-docs-preview --noindex
 *   node apps/docs/scripts/deploy.ts --dist apps/docs/dist --worker mostra-docs --dry-run
 *
 * The token (`CLOUDFLARE_API_TOKEN`, scoped to editing the account's Workers scripts) and the
 * account (`CLOUDFLARE_ACCOUNT_ID`) come from the environment; the token is never printed.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";

const API = "https://api.cloudflare.com/client/v4";
/** The date the Worker's runtime behaves as of. Moved on purpose, never by a deploy. */
export const COMPATIBILITY_DATE = "2026-11-01";

/** One file of the assets manifest. */
export interface AssetEntry {
  readonly hash: string;
  readonly size: number;
}

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".xml": "application/xml",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".wasm": "application/wasm",
  ".pf_fragment": "application/octet-stream",
  ".pf_index": "application/octet-stream",
  ".pf_meta": "application/octet-stream",
};

/** A file's content type, as the assets serve it. */
export function contentType(path: string): string {
  return TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";
}

/** Every file below `dir`, as the manifest names them (`/cli/index.html`). */
export function filesOf(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => {
      const path = `${prefix}/${entry.name}`;
      return entry.isDirectory() ? filesOf(dir, path) : entry.isFile() ? [path] : [];
    });
}

/** The assets manifest: each file's 32-hex-digit hash (of its base64 and its extension) and size. */
export function manifestOf(dir: string): Record<string, AssetEntry> {
  const manifest: Record<string, AssetEntry> = {};
  for (const path of filesOf(dir)) {
    const bytes = readFileSync(join(dir, path));
    const hash = createHash("sha256")
      .update(bytes.toString("base64") + extname(path).slice(1))
      .digest("hex")
      .slice(0, 32);
    manifest[path] = { hash, size: bytes.length };
  }
  return manifest;
}

/** The Worker's script, as JavaScript. */
export function workerScript(source: string): string {
  return stripTypeScriptTypes(source, { mode: "strip" });
}

/** What a deploy needs. */
export interface DeployOptions {
  readonly dist: string;
  readonly worker: string;
  readonly workerSource: string;
  readonly accountId: string;
  readonly token: string;
  /** The preview: every response says not to index it, and it's served on workers.dev. */
  readonly noindex: boolean;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

interface Envelope<T> {
  readonly success: boolean;
  readonly errors?: readonly { code?: number; message?: string }[];
  readonly result: T;
}

async function call<T>(fetchImpl: Fetch, what: string, url: string, init: RequestInit): Promise<T> {
  const response = await fetchImpl(url, init);
  const text = await response.text();
  let body: Envelope<T> | undefined;
  try {
    body = JSON.parse(text) as Envelope<T>;
  } catch {
    body = undefined;
  }
  if (!response.ok || !body?.success) {
    const errors = body?.errors?.map((error) =>
      `${error.code ?? ""} ${error.message ?? ""}`.trim(),
    );
    throw new Error(
      `${what} failed: HTTP ${response.status}${errors?.length ? `, ${errors.join("; ")}` : ""}`,
    );
  }
  return body.result;
}

/** Uploads the assets and the script, and deploys them. Returns how many files were uploaded. */
export async function deploy(options: DeployOptions, fetchImpl: Fetch = fetch): Promise<number> {
  const { accountId, worker, token } = options;
  const auth = { Authorization: `Bearer ${token}` };
  const manifest = manifestOf(options.dist);
  const session = await call<{ jwt: string; buckets?: string[][] }>(
    fetchImpl,
    "Starting the assets upload",
    `${API}/accounts/${accountId}/workers/scripts/${worker}/assets-upload-session`,
    {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ manifest }),
    },
  );
  const byHash = new Map(Object.entries(manifest).map(([path, entry]) => [entry.hash, path]));
  let completion = session.jwt;
  let uploaded = 0;
  for (const bucket of session.buckets ?? []) {
    const form = new FormData();
    for (const hash of bucket) {
      const path = byHash.get(hash);
      if (path === undefined)
        throw new Error(`The upload asked for a file it wasn't given (${hash}).`);
      const base64 = readFileSync(join(options.dist, path)).toString("base64");
      form.append(hash, new Blob([base64], { type: contentType(path) }), hash);
      uploaded++;
    }
    const result = await call<{ jwt?: string } | null>(
      fetchImpl,
      "Uploading assets",
      `${API}/accounts/${accountId}/workers/assets/upload?base64=true`,
      { method: "POST", headers: { Authorization: `Bearer ${session.jwt}` }, body: form },
    );
    if (result?.jwt) completion = result.jwt;
  }
  const metadata = {
    main_module: "worker.js",
    compatibility_date: COMPATIBILITY_DATE,
    assets: {
      jwt: completion,
      config: {
        // `/cli` from `cli/index.html`, the address every page is named by; the Worker redirects
        // `/cli.html`, `/cli/` and `/cli/index.html` there for good before the assets would (307).
        html_handling: "drop-trailing-slash",
        not_found_handling: "404-page",
        run_worker_first: true,
      },
    },
    bindings: [
      { type: "assets", name: "ASSETS" },
      ...(options.noindex ? [{ type: "plain_text", name: "NOINDEX", text: "1" }] : []),
    ],
  };
  const script = new FormData();
  script.append(
    "metadata",
    new Blob([JSON.stringify(metadata)], { type: "application/json" }),
    "metadata.json",
  );
  script.append(
    "worker.js",
    new Blob([workerScript(options.workerSource)], { type: "application/javascript+module" }),
    "worker.js",
  );
  await call(
    fetchImpl,
    "Uploading the Worker",
    `${API}/accounts/${accountId}/workers/scripts/${worker}`,
    {
      method: "PUT",
      headers: auth,
      body: script,
    },
  );
  // The preview is served on its workers.dev address; production gets its custom domain by hand,
  // once (D187 item 3), and its workers.dev address is left as the account has it.
  if (options.noindex) {
    await call(
      fetchImpl,
      "Turning on the preview's workers.dev address",
      `${API}/accounts/${accountId}/workers/scripts/${worker}/subdomain`,
      {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true, previews_enabled: false }),
      },
    );
  }
  return uploaded;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      dist: { type: "string" },
      worker: { type: "string" },
      noindex: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
    },
  });
  const dist = values.dist;
  const worker = values.worker;
  if (!dist || !worker || !/^[a-z0-9-]+$/.test(worker)) {
    console.error(
      "usage: node apps/docs/scripts/deploy.ts --dist <dir> --worker <name> [--noindex] [--dry-run]",
    );
    process.exit(2);
  }
  const workerSource = readFileSync(new URL("../worker/index.ts", import.meta.url), "utf8");
  const manifest = manifestOf(dist);
  const count = Object.keys(manifest).length;
  if (values["dry-run"]) {
    workerScript(workerSource);
    console.log(`✓ ${count} files and the Worker are ready for ${worker} (dry run, nothing sent)`);
  } else {
    const token = process.env["CLOUDFLARE_API_TOKEN"];
    const accountId = process.env["CLOUDFLARE_ACCOUNT_ID"];
    if (!token || !accountId) {
      console.error(
        "Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (the docs environments hold them).",
      );
      process.exit(1);
    }
    const uploaded = await deploy({
      dist,
      worker,
      workerSource,
      accountId,
      token,
      noindex: values.noindex,
    });
    console.log(`✓ deployed ${worker}: ${count} files, ${uploaded} of them new`);
  }
}
