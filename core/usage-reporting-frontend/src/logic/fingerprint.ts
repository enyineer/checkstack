import type { ClientErrorEntry } from "./types";
import {
  isLineTerminator,
  isRegexWhitespace,
  lastLineTerminatorBefore,
  lineColumnTailStart,
  MAX_CLIENT_ERROR_ENTRIES,
  MAX_UI_COUNT,
  normalizeErrorClass,
} from "@checkstack/usage-reporting-common";

/** A stack frame reduced to what is allowed to leave the browser (hashed). */
export interface ParsedFrame {
  /** Origin of the script, when it was an absolute URL. */
  origin: string | undefined;
  /** Path of the script with query, hash, line and column removed. */
  file: string;
  /** Function name, or `<anonymous>`. */
  fn: string;
}

/** A frame line split into its function name (if any) and its location. */
interface FrameParts {
  fn: string | undefined;
  location: string;
}

function skipWhitespace({ line, from }: { line: string; from: number }): number {
  let index = from;
  while (index < line.length && isRegexWhitespace(line.charAt(index))) index++;
  return index;
}

function firstLineTerminatorFrom({ line, from }: { line: string; from: number }): number {
  for (let index = from; index < line.length; index++) {
    if (isLineTerminator(line.charAt(index))) return index;
  }
  return line.length;
}

/**
 * The first `separator` at or after `minEnd` that can end the function name
 * starting at `nameStart`:
 * its location (after the separator, up to `tail`) is non-empty and has no line
 * terminator, and the name before it has none either. `-1` when none.
 */
function nameEnd({
  line,
  nameStart,
  minEnd,
  separator,
  tail,
}: {
  line: string;
  nameStart: number;
  minEnd: number;
  separator: string;
  tail: number;
}): number {
  const lastTerminator = lastLineTerminatorBefore({ line, end: tail });
  const firstTerminator = firstLineTerminatorFrom({ line, from: nameStart });
  const from = Math.max(minEnd, lastTerminator + 1 - separator.length);
  const end = line.indexOf(separator, from);
  if (end === -1 || end + separator.length >= tail || end > firstTerminator) return -1;
  return end;
}

/**
 * V8 / JavaScriptCore `at fn (location:1:2)` or `at location:1:2`: the
 * captures of `/^\s*at (?:(.+?) \()?(.+?):\d+:\d+\)?\s*$/`, in linear time
 * (the regex backtracks polynomially on a crafted line).
 */
export function parseV8Frame({ line }: { line: string }): FrameParts | undefined {
  const head = skipWhitespace({ line, from: 0 });
  if (!line.startsWith("at ", head)) return undefined;
  const start = head + 3;
  const tail = lineColumnTailStart({ line, paren: "optional" });
  if (tail === -1) return undefined;
  const end = nameEnd({ line, nameStart: start, minEnd: start + 1, separator: " (", tail });
  if (end !== -1) return { fn: line.slice(start, end), location: line.slice(end + 2, tail) };
  if (start >= tail || lastLineTerminatorBefore({ line, end: tail }) >= start) return undefined;
  return { fn: undefined, location: line.slice(start, tail) };
}

/**
 * Gecko `fn@location:1:2`: the captures of `/^\s*(.*?)@(.+?):\d+:\d+\s*$/`,
 * in linear time.
 */
export function parseGeckoFrame({ line }: { line: string }): FrameParts | undefined {
  const start = skipWhitespace({ line, from: 0 });
  const tail = lineColumnTailStart({ line, paren: "none" });
  if (tail === -1) return undefined;
  const end = nameEnd({ line, nameStart: start, minEnd: start, separator: "@", tail });
  if (end === -1) return undefined;
  return { fn: line.slice(start, end), location: line.slice(end + 1, tail) };
}
const NO_LOCATION = new Set(["<anonymous>", "native", "[native code]", "unknown"]);

/**
 * The first frame of a V8, Gecko or JavaScriptCore stack that has a script
 * location, reduced to `{ origin, file, fn }`. Line and column numbers, the
 * query string and the URL hash are dropped so the same code location hashes
 * identically on every machine.
 */
export function parseTopFrame({
  stack,
}: {
  stack: string | undefined;
}): ParsedFrame | undefined {
  if (stack === undefined) return undefined;
  for (const line of stack.split("\n")) {
    const match = parseV8Frame({ line }) ?? parseGeckoFrame({ line });
    if (match === undefined) continue;
    const { location } = match;
    if (location === "" || NO_LOCATION.has(location)) continue;
    const parsed = splitLocation({ location });
    return {
      ...parsed,
      fn: normalizeFunction({ fn: match.fn }),
    };
  }
  return undefined;
}

function splitLocation({ location }: { location: string }): {
  origin: string | undefined;
  file: string;
} {
  const withoutQuery = location.split(/[?#]/)[0] ?? location;
  try {
    const url = new URL(withoutQuery);
    return { origin: url.origin === "null" ? url.protocol : url.origin, file: url.pathname };
  } catch {
    return { origin: undefined, file: withoutQuery };
  }
}

function normalizeFunction({ fn }: { fn: string | undefined }): string {
  const cleaned = (fn ?? "").replace(/^async /, "").replace(/^new /, "").trim();
  return cleaned === "" ? "<anonymous>" : cleaned;
}

/**
 * Bundlers append a content hash to a file name (`index-Dk3jf92x.js`), and a
 * plugin remote's URL carries its version (`/assets/plugins/<pkg>/@1.2.0/`),
 * both of which change every release. Strip them so a fingerprint survives a
 * rebuild of the same code.
 */
export function stripBundleHash({ file }: { file: string }): string {
  return file
    .replace(
      /(\/assets\/plugins\/(?:(?:@|%40)[^/]+\/)?[^/]+)\/(?:@|%40)[^/]+(?=\/)/i,
      "$1",
    )
    .replace(/-[A-Za-z0-9_]{8}(?=\.(?:m?js|cjs)$)/, "");
}

/**
 * The first-party plugin a script belongs to, or `unknown`. Only
 * `@checkstack/<name>-frontend` packages are named (a third-party plugin's name
 * could identify an organization).
 */
export function pluginIdFromPath({ file }: { file: string }): string {
  const decoded = file.replaceAll(/%40/gi, "@");
  const remote = /\/assets\/plugins\/@checkstack\/([a-z0-9-]+?)-frontend(?:\/|$)/.exec(
    decoded,
  );
  if (remote?.[1]) return remote[1];
  const source = /\/(?:core|plugins)\/([a-z0-9-]+?)-frontend\/src\//.exec(decoded);
  if (source?.[1]) return source[1];
  return "unknown";
}

/** `<file>:<function>` with the origin stripped: the text that gets hashed. */
export function locationText({ frame }: { frame: ParsedFrame | undefined }): string {
  if (frame === undefined) return "<unknown>:<anonymous>";
  return `${stripBundleHash({ file: frame.file })}:${frame.fn}`;
}

/** The first 16 hex chars of the SHA-256 of `text`, or undefined without WebCrypto. */
export async function hashLocation({
  text,
}: {
  text: string;
}): Promise<string | undefined> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle === undefined) return undefined;
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}

/**
 * The error constructor name when it is on the built-in allowlist, else
 * `Error` (a plugin-defined class name could identify a third-party plugin).
 * The server enforces the same allowlist; this keeps the batch valid.
 */
export function errorClassOf({ error }: { error: unknown }): string {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? (error as { name?: unknown }).name
      : undefined;
  if (typeof name === "string" && normalizeErrorClass({ name }) !== "Error") {
    return normalizeErrorClass({ name });
  }
  // A rejection with a string, number or plain object has no class of its own.
  return typeof error === "object" && error !== null ? "Error" : "NonError";
}

/**
 * What a window `error` event carries to fingerprint, or `undefined` to skip
 * it. A cross-origin script error ("Script error.") arrives with no error
 * object at all; there is nothing to fingerprint, and reporting it would only
 * add a meaningless `NonError` entry.
 */
export function errorOfErrorEvent({
  event,
}: {
  event: { error?: unknown };
}): { error: unknown } | undefined {
  return event.error === undefined || event.error === null
    ? undefined
    : { error: event.error };
}

/**
 * Reduce a thrown value to `{ errorClass, locationHash, pluginId }`. Returns
 * `undefined` when the error must not be reported: the top frame belongs to
 * another origin (a browser extension, a third-party script) or WebCrypto is
 * unavailable. The message and the stack are never part of the result.
 */
export async function fingerprintClientError({
  error,
  ownOrigin,
}: {
  error: unknown;
  ownOrigin: string;
}): Promise<Omit<ClientErrorEntry, "count"> | undefined> {
  const stack =
    typeof error === "object" && error !== null && "stack" in error
      ? (error as { stack?: unknown }).stack
      : undefined;
  const frame = parseTopFrame({
    stack: typeof stack === "string" ? stack : undefined,
  });
  if (frame?.origin !== undefined && frame.origin !== ownOrigin) {
    // Skip errors thrown by code we do not ship (extensions, ad scripts).
    return undefined;
  }
  const locationHash = await hashLocation({ text: locationText({ frame }) });
  if (locationHash === undefined) return undefined;
  return {
    errorClass: errorClassOf({ error }),
    locationHash,
    pluginId: frame ? pluginIdFromPath({ file: frame.file }) : "unknown",
  };
}

/**
 * Dedupes and counts fingerprints in memory until the next flush. Pure and
 * bounded: a storm of distinct errors cannot grow the buffer without limit.
 */
export class ClientErrorBatcher {
  private readonly entries = new Map<string, ClientErrorEntry>();

  constructor(private readonly maxDistinct = 200) {}

  record({ fingerprint }: { fingerprint: Omit<ClientErrorEntry, "count"> }): void {
    const key = `${fingerprint.errorClass}|${fingerprint.locationHash}|${fingerprint.pluginId}`;
    const existing = this.entries.get(key);
    if (existing) {
      existing.count += 1;
      return;
    }
    if (this.entries.size >= this.maxDistinct) return;
    this.entries.set(key, { ...fingerprint, count: 1 });
  }

  get pending(): boolean {
    return this.entries.size > 0;
  }

  /** Take one batch within the contract caps; the rest stays buffered. */
  drain(): { errors: ClientErrorEntry[] } | undefined {
    if (this.entries.size === 0) return undefined;
    const errors: ClientErrorEntry[] = [];
    for (const [key, entry] of this.entries) {
      if (errors.length >= MAX_CLIENT_ERROR_ENTRIES) break;
      const count = Math.min(entry.count, MAX_UI_COUNT);
      errors.push({ ...entry, count });
      if (entry.count > count) entry.count -= count;
      else this.entries.delete(key);
    }
    return { errors };
  }
}
