import { createHash } from "node:crypto";
import {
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

/** `at fn (file:line:col)` and `at file:line:col`. */
const FRAME_WITH_FN = /^\s*at\s+(?:async\s+)?(.+?)\s+\((.+?):\d+:\d+\)\s*$/;
const FRAME_BARE = /^\s*at\s+(?:async\s+)?(.+?):\d+:\d+\s*$/;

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
    const withFn = FRAME_WITH_FN.exec(line);
    const bare = withFn ? undefined : FRAME_BARE.exec(line);
    const file = withFn?.[2] ?? bare?.[1];
    if (file === undefined) continue;
    const relative = repoRelativePath({ file });
    if (relative === undefined) continue;
    const fn = withFn?.[1] ?? "anonymous";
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
