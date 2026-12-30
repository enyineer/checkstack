import {
  chmod,
  mkdir,
  rename,
  rm,
  symlink,
  writeFile,
  link,
  lstat,
  readlink,
} from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";

/**
 * Unpack a downloaded archive WITHOUT root and WITHOUT running anything: the
 * bytes are parsed in-process (no `tar` subprocess), every entry is checked
 * against the destination, and the result is written to a temp directory that
 * is renamed into place only when everything extracted.
 *
 * Safety rules, each with a test:
 * - an absolute path or a `..` segment is refused;
 * - only files, directories, symlinks and hard links are accepted (no devices);
 * - a link whose target resolves outside the destination is refused;
 * - setuid/setgid/sticky bits are dropped; only the user execute bit is kept.
 */

const BLOCK = 512;

interface TarEntry {
  name: string;
  type: "file" | "dir" | "symlink" | "hardlink";
  mode: number;
  linkName: string;
  data: Uint8Array;
}

function readString({
  buf,
  start,
  length,
}: {
  buf: Uint8Array;
  start: number;
  length: number;
}): string {
  let end = start;
  const limit = start + length;
  while (end < limit && buf[end] !== 0) end++;
  return new TextDecoder().decode(buf.subarray(start, end));
}

function readOctal({
  buf,
  start,
  length,
}: {
  buf: Uint8Array;
  start: number;
  length: number;
}): number {
  const text = readString({ buf, start, length }).trim();
  return text === "" ? 0 : Number.parseInt(text, 8);
}

/** Parse tar bytes. A stream may end without the two zero blocks (apk segments), and several streams may follow each other. */
export function parseTar({ tar }: { tar: Uint8Array }): TarEntry[] {
  const entries: TarEntry[] = [];
  let offset = 0;
  let longName: string | undefined;
  let paxPath: string | undefined;
  while (offset + BLOCK <= tar.byteLength) {
    const header = tar.subarray(offset, offset + BLOCK);
    if (header.every((byte) => byte === 0)) {
      offset += BLOCK;
      continue;
    }
    let name = readString({ buf: header, start: 0, length: 100 });
    const prefix = readString({ buf: header, start: 345, length: 155 });
    const typeFlag = String.fromCodePoint(header[156] || 0x30);
    const size = readOctal({ buf: header, start: 124, length: 12 });
    const mode = readOctal({ buf: header, start: 100, length: 8 });
    const linkName = readString({ buf: header, start: 157, length: 100 });
    const dataStart = offset + BLOCK;
    const data = tar.subarray(dataStart, dataStart + size);
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK;
    if (typeFlag === "L") {
      longName = readString({ buf: data, start: 0, length: data.byteLength });
      continue;
    }
    if (typeFlag === "x") {
      const match = /(?:^|\n)\d{1,10} path=([^\n]*)\n/.exec(
        new TextDecoder().decode(data),
      );
      paxPath = match?.[1];
      continue;
    }
    if (typeFlag === "g") continue;
    if (prefix !== "") name = `${prefix}/${name}`;
    name = longName ?? paxPath ?? name;
    longName = undefined;
    paxPath = undefined;
    const type =
      typeFlag === "0" || typeFlag === "7"
        ? "file"
        : typeFlag === "5"
          ? "dir"
          : typeFlag === "2"
            ? "symlink"
            : typeFlag === "1"
              ? "hardlink"
              : undefined;
    if (type === undefined)
      throw new Error(`Unsupported entry type "${typeFlag}" for ${name}`);
    entries.push({ name, type, mode, linkName, data });
  }
  return entries;
}

/** The destination-relative path of an entry, or an error when it would escape. */
export function safeRelative({
  name,
  strip,
}: {
  name: string;
  strip: number;
}): string | undefined {
  if (name.startsWith("/") || /(^|\/)\.\.(\/|$)/.test(name)) {
    throw new Error(`Refusing unsafe path in archive: ${name}`);
  }
  const parts = name.split("/").filter((part) => part !== "" && part !== ".");
  const stripped = parts.slice(strip);
  return stripped.length === 0 ? undefined : stripped.join("/");
}

function insideDestination({
  destination,
  target,
}: {
  destination: string;
  target: string;
}): boolean {
  const relative = path.relative(destination, target);
  return (
    relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative)
  );
}

export type ArchiveKind = "apk" | "tar.gz";

/**
 * Extract `archive` into `destination` (created; merged when it exists).
 * `apk` drops the package metadata files (those whose name starts with a dot).
 */
export async function extractArchive({
  archive,
  kind,
  destination,
  strip = 0,
}: {
  archive: Uint8Array;
  kind: ArchiveKind;
  destination: string;
  strip?: number;
}): Promise<{ files: number }> {
  // gunzipSync decodes concatenated gzip members (an apk is three of them).
  const tar = gunzipSync(archive);
  const entries = parseTar({ tar });
  await mkdir(destination, { recursive: true });
  let files = 0;
  const hardLinks: Array<{ to: string; from: string }> = [];
  for (const entry of entries) {
    const relative = safeRelative({ name: entry.name, strip });
    if (relative === undefined) continue;
    if (
      kind === "apk" &&
      path.basename(relative).startsWith(".") &&
      !relative.includes("/")
    )
      continue;
    const target = path.join(destination, relative);
    if (!insideDestination({ destination, target }) && target !== destination) {
      throw new Error(`Refusing path outside the destination: ${entry.name}`);
    }
    if (entry.type === "dir") {
      await mkdir(target, { recursive: true });
      continue;
    }
    await mkdir(path.dirname(target), { recursive: true });
    if (entry.type === "file") {
      await writeFile(target, entry.data);
      // Keep rwx for the owner only: no setuid/setgid/sticky, nothing for group/other writes.
      await chmod(target, entry.mode & 0o100 ? 0o755 : 0o644);
      files += 1;
    } else if (entry.type === "symlink") {
      const resolved = path.resolve(path.dirname(target), entry.linkName);
      if (
        path.isAbsolute(entry.linkName) ||
        !insideDestination({ destination, target: resolved })
      ) {
        throw new Error(
          `Refusing a link that leaves the destination: ${entry.name} -> ${entry.linkName}`,
        );
      }
      await rm(target, { force: true });
      await symlink(entry.linkName, target);
    } else {
      const from = safeRelative({ name: entry.linkName, strip });
      if (from === undefined) throw new Error(`Bad hard link ${entry.name}`);
      hardLinks.push({ to: target, from: path.join(destination, from) });
    }
  }
  for (const { to, from } of hardLinks) {
    if (!insideDestination({ destination, target: from }))
      throw new Error(`Refusing hard link ${from}`);
    await rm(to, { force: true });
    await link(from, to);
  }
  return { files };
}

/** Move a fully extracted directory into place atomically (replacing a previous copy). */
export async function installDirectory({
  staged,
  final,
}: {
  staged: string;
  final: string;
}): Promise<void> {
  await mkdir(path.dirname(final), { recursive: true });
  const old = path.join(
    path.dirname(final),
    `.old-${path.basename(final)}-${crypto.randomUUID()}`,
  );
  const existing = await lstat(final).then(
    () => true,
    () => false,
  );
  if (existing) await rename(final, old);
  try {
    await rename(staged, final);
  } catch (error) {
    if (existing) await rename(old, final).catch(() => {});
    throw error;
  }
  if (existing) await rm(old, { recursive: true, force: true });
}

export async function readLinkTarget({
  file,
}: {
  file: string;
}): Promise<string> {
  return readlink(file);
}
