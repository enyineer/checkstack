import { createHash } from "node:crypto";
import {
  isLineTerminator,
  isRegexWhitespace,
  lastLineTerminatorBefore,
  lineColumnTailStart,
  normalizeErrorClass,
  PLUGIN_ID_PATTERN,
} from "@checkstack/usage-reporting-common";
import type { FirstPartyMatcher } from "./first-party";

export interface ErrorFingerprintInput {
  errorClass: string;
  locationHash: string;
  pluginId: string;
}

const PLUGIN_ID = PLUGIN_ID_PATTERN;

/** Frames that belong to this repo (workspace or an installed first-party package). */
const REPO_MARKERS = ["/core/", "/plugins/", "/node_modules/@checkstack/"];

/**
 * Where the capture after `^\s*at\s+(?:async\s+)?` may start, in the order the
 * regex engine tries them (greedy `\s+`, `async` first, then backtracking).
 */
function frameCaptureStarts({ line }: { line: string }): number[] {
  let head = 0;
  while (head < line.length && isRegexWhitespace(line.charAt(head))) head++;
  if (!line.startsWith("at", head)) return [];
  head += 2;
  let run = head;
  while (run < line.length && isRegexWhitespace(line.charAt(run))) run++;
  if (run === head) return [];
  const starts: number[] = [];
  if (line.startsWith("async", run)) {
    let asyncRun = run + 5;
    while (asyncRun < line.length && isRegexWhitespace(line.charAt(asyncRun))) asyncRun++;
    for (let start = asyncRun; start > run + 5; start--) starts.push(start);
  }
  for (let start = run; start > head; start--) starts.push(start);
  return starts;
}

/**
 * `at file:line:col`: the captures of
 * `/^\s*at\s+(?:async\s+)?(.+?):\d+:\d+\s*$/`, in linear time (the regex
 * backtracks polynomially on a crafted line).
 */
export function parseBareFrame({ line }: { line: string }): { file: string } | undefined {
  const tail = lineColumnTailStart({ line, paren: "none" });
  if (tail === -1) return undefined;
  const lastTerminator = lastLineTerminatorBefore({ line, end: tail });
  for (const start of frameCaptureStarts({ line })) {
    if (start < tail && start > lastTerminator) return { file: line.slice(start, tail) };
  }
  return undefined;
}

/**
 * `at fn (file:line:col)`: the captures of
 * `/^\s*at\s+(?:async\s+)?(.+?)\s+\((.+?):\d+:\d+\)\s*$/`, in linear time.
 * The function name ends at the first whitespace run that leads to a `(`
 * whose remainder is a valid `file:line:col)` location.
 */
export function parseFrameWithFn({
  line,
}: {
  line: string;
}): { fn: string; file: string } | undefined {
  const tail = lineColumnTailStart({ line, paren: "required" });
  if (tail === -1) return undefined;
  const lastTerminator = lastLineTerminatorBefore({ line, end: tail });
  // nextNameEnd[i]: the first index >= i where the name may end (a whitespace
  // run leading to a valid `(`); nextTerminator[i]: the first line terminator >= i.
  const nextNameEnd = new Int32Array(tail + 1).fill(-1);
  const nextTerminator = new Int32Array(tail + 1).fill(tail);
  let runEnd = tail;
  for (let index = tail - 1; index >= 0; index--) {
    const char = line.charAt(index);
    let nameEnd = false;
    if (isRegexWhitespace(char)) {
      const file = runEnd + 1;
      nameEnd = line.charAt(runEnd) === "(" && file < tail && file > lastTerminator;
    } else {
      runEnd = index;
    }
    nextNameEnd[index] = nameEnd ? index : nextNameEnd[index + 1]!;
    nextTerminator[index] = isLineTerminator(char) ? index : nextTerminator[index + 1]!;
  }
  for (const start of frameCaptureStarts({ line })) {
    if (start >= tail) continue;
    const nameEnd = nextNameEnd[start + 1]!;
    if (nameEnd === -1 || nextTerminator[start]! < nameEnd) continue;
    let paren = nameEnd;
    while (isRegexWhitespace(line.charAt(paren))) paren++;
    return { fn: line.slice(start, nameEnd), file: line.slice(paren + 1, tail) };
  }
  return undefined;
}

/**
 * The path relative to the repo root (`core/foo/src/x.ts`), so the same code
 * hashes the same on every install, whatever the checkout path.
 */
function repoRelativePath({ file }: { file: string }): string | undefined {
  const normalized = file.replace(/^file:\/\//, "").replaceAll("\\", "/");
  let best: string | undefined;
  for (const marker of REPO_MARKERS) {
    const index = normalized.lastIndexOf(marker);
    if (index === -1) continue;
    const relative =
      marker === "/node_modules/@checkstack/"
        ? normalized.slice(index + "/node_modules/".length)
        : normalized.slice(index + 1);
    if (best === undefined || relative.length > best.length) best = relative;
  }
  return best;
}

/**
 * The top in-repo frame of a stack as `file:function`, with no line numbers.
 * `undefined` when no frame belongs to this repo.
 */
export function topRepoFrame({ stack }: { stack: string }): string | undefined {
  for (const line of stack.split("\n")) {
    const withFn = parseFrameWithFn({ line });
    const bare = withFn ? undefined : parseBareFrame({ line });
    const file = withFn?.file ?? bare?.file;
    if (file === undefined) continue;
    const relative = repoRelativePath({ file });
    if (relative === undefined) continue;
    const fn = withFn?.fn ?? "anonymous";
    return `${relative}:${fn}`;
  }
  return undefined;
}

/** sha256 of the location, truncated to 16 hex chars. */
export function hashLocation({ location }: { location: string }): string {
  return createHash("sha256").update(location).digest("hex").slice(0, 16);
}

/**
 * Reduce a caught error to an anonymous fingerprint: the error class, a hash
 * of the top in-repo `file:function`, and the owning plugin id. The message,
 * the stack and any data are NEVER part of the result. Never throws.
 */
export function fingerprintError({
  error,
  pluginId,
}: {
  error: unknown;
  pluginId: string | undefined;
}): ErrorFingerprintInput {
  let errorClass = "Error";
  let location = "unknown";
  try {
    if (error !== null && typeof error === "object") {
      const name = (error as { constructor?: { name?: unknown } }).constructor
        ?.name;
      errorClass = normalizeErrorClass({ name });
      const stack = (error as { stack?: unknown }).stack;
      if (typeof stack === "string") {
        location = topRepoFrame({ stack }) ?? "unknown";
      }
    }
  } catch {
    // A hostile getter must not break error reporting.
  }
  return {
    errorClass,
    locationHash: hashLocation({ location }),
    pluginId:
      pluginId !== undefined && PLUGIN_ID.test(pluginId) ? pluginId : "unknown",
  };
}

/**
 * Make a fingerprint safe to store and report, whoever produced it (the
 * browser is never trusted): the class is reduced to the built-in allowlist
 * and the plugin id must be first-party, else `unknown`. A third-party class
 * or plugin name could identify an organisation.
 */
export function sanitizeFingerprint({
  fingerprint,
  firstParty,
}: {
  fingerprint: ErrorFingerprintInput;
  firstParty: FirstPartyMatcher;
}): ErrorFingerprintInput {
  return {
    errorClass: normalizeErrorClass({ name: fingerprint.errorClass }),
    locationHash: fingerprint.locationHash,
    pluginId: firstParty.isFirstPartyPluginId(fingerprint.pluginId)
      ? fingerprint.pluginId
      : "unknown",
  };
}
