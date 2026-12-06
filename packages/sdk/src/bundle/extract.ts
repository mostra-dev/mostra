/**
 * Unpacking a downloaded archive (RT-01) into a new, empty directory. Only regular files,
 * directories and symbolic links are accepted, all under the archive's one top directory, which is
 * stripped; an entry's path must be relative, with no `..`, `.` or empty part and no backslash on
 * any platform (nor, on Windows, a colon: tar 8's parser hands paths over as the archive holds
 * them, MT-10), and no path may appear twice. Links are made only after every file
 * and directory is written, and after every link's own directory, so no write and no link ever
 * goes through one. Setup then checks the whole tree
 * against the bundle's file list (`checkTree`), which refuses any file or link it doesn't list and
 * any link that leaves the bundle. A pinned archive's SHA-256 is checked before any of this. A
 * Windows archive holds no links at all (D153): one that does is refused, since its junctions are
 * made by setup, from `files.json`.
 *
 * The files are written synchronously as node-tar's parser reads them (tar 8's pull parser, fed the
 * decompressed archive, MT-10; tar 8's own readers would also bound the decompression ratio, which
 * a pinned archive, checked by its SHA-256 first, doesn't need). node-tar's own `extract` checks
 * and clobbers what each path already holds, and on Windows writes one entry at a time; into an
 * empty directory none of that is needed, and a first install wrote its ~50,000 files 4 to 10
 * times slower for it: 6 minutes on Windows arm64 (#88, VERIFIED_FACTS, MT-02).
 */
import { closeSync, createReadStream, mkdirSync, openSync, symlinkSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createGunzip } from "node:zlib";
import { createDiagnostic, RpcError } from "@mostra/protocol";
import { Parser } from "tar";

const FILES = new Set(["File", "OldFile", "ContiguousFile"]);

/** Options of {@link extractBundle}. */
export interface ExtractOptions {
  /** `keep` extracts symbolic links; `refuse` refuses an archive that has any (Windows'). */
  readonly links?: "keep" | "refuse";
}

/** An entry a bundle's archive never has, or an archive that doesn't read as a tar at all. */
class ArchiveRefused extends Error {}

/**
 * Whether `error` is two of the archive's entries meeting where the file system names them as one
 * path: a file where a directory must go, a directory or file already there, names the file system
 * folds alike (`σ` and `ς`, `ß` and `ss`). The directory is new and only this extractor writes in
 * it, so these are never the disk's failure (the Opus review of MT-02).
 */
function collides(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "EEXIST" || code === "ENOTDIR" || code === "EISDIR";
}

/** Extracts `archive` (a `.tar.gz` with one top directory `top`) into the empty directory `into`. */
export async function extractBundle(
  archive: string,
  into: string,
  top: string,
  options: ExtractOptions = {},
): Promise<void> {
  try {
    await unpack(archive, resolve(into), top, options.links === "refuse");
  } catch (error) {
    if (error instanceof ArchiveRefused) {
      throw new RpcError(createDiagnostic("MOSTRA_ENV_BUNDLE_INVALID", { message: error.message }));
    }
    const code = (error as NodeJS.ErrnoException).code;
    // The file system failing (a full disk, a permission) isn't the archive's fault.
    if (typeof code === "string" && /^E[A-Z]+$/.test(code) && code !== "EOF") {
      throw new RpcError(
        createDiagnostic("MOSTRA_ENV_BUNDLE_DOWNLOAD_FAILED", {
          message: `The runtime bundle couldn't be written to ${into}: ${(error as Error).message}${code === "ENOSPC" ? " (the disk is full)" : ""}`,
        }),
      );
    }
    throw new RpcError(
      createDiagnostic("MOSTRA_ENV_BUNDLE_INVALID", {
        message: `The runtime bundle's archive couldn't be read: ${(error as Error).message}`,
      }),
    );
  }
}

/** The path below `top` an entry names, as parts, or why it is refused. */
export function entryParts(path: string, top: string, windows: boolean): string[] | string {
  const parts = path.split("/");
  if (parts[0] !== top) return "it is outside the bundle's directory";
  // A directory's name ends with a slash.
  if (parts.length > 1 && parts.at(-1) === "") parts.pop();
  const below = parts.slice(1);
  for (const part of below) {
    if (part === "" || part === "." || part === "..") return "its path isn't a plain relative one";
    if (part.includes("\\") || (windows && part.includes(":"))) {
      return "its path holds a character a bundle's paths never have";
    }
  }
  return below;
}

async function unpack(archive: string, root: string, top: string, refuseLinks: boolean) {
  const windows = process.platform === "win32";
  const seen = new Set<string>();
  const made = new Set<string>([root]);
  const links: { path: string; target: string }[] = [];
  const ensureDir = (dir: string): void => {
    if (made.has(dir)) return;
    mkdirSync(dir, { recursive: true, mode: 0o755 });
    for (let at = dir; !made.has(at); at = dirname(at)) made.add(at);
  };
  let failure: unknown;
  let open: number | undefined;
  const fail = (error: unknown): void => {
    failure ??= error;
  };
  const refuse = (path: string, type: string, why: string): void =>
    fail(
      new ArchiveRefused(
        `The runtime bundle's archive holds an entry a bundle never has: ${path} (${type}): ${why}.`,
      ),
    );

  // tar 8's parser is pulled (MT-10): each chunk of the decompressed archive is pushed, then its
  // events are taken until it needs more, so every write happens in the order the archive holds.
  const parser = new Parser({ strict: true });
  /** The file being written, while its body's events come. */
  let writing: number | undefined;
  let ended = false;
  const take = (): void => {
    for (let event = parser.next(); event !== undefined; event = parser.next()) {
      if (event.type === "end") {
        ended = true;
        return;
      }
      if (event.type === "body") {
        if (writing === undefined || failure !== undefined) continue;
        try {
          const data = event.data;
          let at = 0;
          while (at < data.length) at += writeSync(writing, data, at);
        } catch (error) {
          fail(error);
        }
        continue;
      }
      if (event.type === "entryEnd") {
        if (writing !== undefined) {
          const fd = writing;
          writing = undefined;
          open = undefined;
          try {
            closeSync(fd);
          } catch (error) {
            fail(error);
          }
        }
        continue;
      }
      const entry = event.entry;
      const type = String(entry.type);
      if (failure !== undefined) continue;
      const parts = entryParts(entry.path, top, windows);
      if (typeof parts === "string") {
        refuse(entry.path, type, parts);
        continue;
      }
      const path = parts.length === 0 ? root : join(root, ...parts);
      // Windows and macOS keep one file for names that differ only in case or (macOS) in Unicode
      // normalization, so those are the same path there.
      const key =
        windows || process.platform === "darwin" ? path.normalize("NFC").toLowerCase() : path;
      if (parts.length > 0 && seen.has(key)) {
        refuse(entry.path, type, "its path appears twice");
        continue;
      }
      seen.add(key);
      try {
        if (type === "Directory") {
          ensureDir(path);
        } else if (type === "SymbolicLink" && parts.length > 0) {
          if (refuseLinks) refuse(entry.path, type, "a Windows bundle's links are made by setup");
          else if (!entry.linkpath) refuse(entry.path, type, "it links to nothing");
          else links.push({ path, target: entry.linkpath });
        } else if (FILES.has(type) && parts.length > 0) {
          ensureDir(dirname(path));
          // A new file only (`wx`): nothing that was there before, a link least of all, is written to.
          writing = openSync(path, "wx", (entry.mode ?? 0) & 0o111 ? 0o755 : 0o644);
          open = writing;
        } else {
          refuse(entry.path, type, "a bundle holds only files, directories and links");
        }
      } catch (error) {
        if (collides(error))
          refuse(
            entry.path,
            type,
            "its path meets another entry's, as this file system names them",
          );
        else fail(error);
      }
    }
  };
  // The parser throws at a damaged header or a cut-off archive (strict), and the decompressor at a
  // bad gzip stream: both are the archive's. Reading the file failing is the disk's.
  const parse = (step: () => void): void => {
    try {
      step();
    } catch (error) {
      fail(
        new ArchiveRefused(
          `The runtime bundle's archive couldn't be read: ${(error as Error).message}`,
        ),
      );
    }
  };
  const source = createReadStream(archive, { highWaterMark: 1024 * 1024 });
  const gunzip = createGunzip();
  source.on("error", (error) => gunzip.destroy(error));
  source.pipe(gunzip);
  try {
    try {
      for await (const chunk of gunzip) {
        parse(() => {
          parser.push(chunk as Buffer);
          take();
        });
        if (failure !== undefined) break;
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      fail(
        typeof code === "string" && code.startsWith("Z_")
          ? new ArchiveRefused(
              `The runtime bundle's archive couldn't be read: ${(error as Error).message}`,
            )
          : error,
      );
    }
    if (failure === undefined) {
      parse(() => {
        parser.end();
        take();
      });
      if (failure === undefined && !ended)
        fail(
          new ArchiveRefused(
            "The runtime bundle's archive couldn't be read: it ends before its end.",
          ),
        );
    }
  } finally {
    source.destroy();
    gunzip.destroy();
    if (open !== undefined) closeSync(open);
  }
  if (failure !== undefined) throw failure;
  // Every link's directory first, while no link exists: a link whose path another entry lies
  // beneath (another link included) then meets a real directory and is refused, and no directory is
  // ever made or reached through a link (the GPT review of MT-02).
  const refused = (path: string, why: string): ArchiveRefused =>
    new ArchiveRefused(
      `The runtime bundle's archive holds an entry a bundle never has: ${path} (SymbolicLink): ${why}.`,
    );
  for (const link of links) {
    try {
      ensureDir(dirname(link.path));
    } catch (error) {
      if (collides(error)) throw refused(link.path, "it lies beneath a file");
      throw error;
    }
  }
  for (const link of links) {
    try {
      symlinkSync(link.target, link.path);
    } catch (error) {
      // Its path is a directory other entries filled (the link would have been written through), or
      // a name the file system folds with another entry's.
      if (collides(error))
        throw refused(link.path, "other entries are inside it, or meet its path");
      throw error;
    }
  }
}
