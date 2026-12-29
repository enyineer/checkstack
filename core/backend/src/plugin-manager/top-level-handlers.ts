import { pluginError } from "@checkstack/common/host";
/**
 * Top-level `/api/{segment}` HTTP handlers contributed by plugins through
 * `RpcService.registerTopLevelHttpHandler`.
 *
 * They are dispatched BEFORE the `/api/:pluginId/*` plugin resolution, because
 * their first path segment is not a plugin id. A segment never shadows a real
 * plugin: the lookup only applies when no plugin metadata exists for it.
 *
 * Registration state is per-process by construction (every pod registers the
 * same handlers at boot), so a module-level registry is correct here.
 */

type HttpHandler = (req: Request) => Promise<Response>;

const SEGMENT_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

export const REDACTED_PATH_SEGMENT = "[redacted]";

interface Mount {
  handler: HttpHandler;
  /** The plugin that mounted it. */
  owner: string;
  /** How many path segments directly after the mount are secrets. */
  secretPathSegments: number;
  /** Largest request body the mount accepts; absent = the platform default. */
  maxBodyBytes?: number;
}

/** Mounted segments. Kept apart from the plugin handler map so a `/api/push`
 *  mount can never prefix-match a plugin whose id merely starts with `push`. */
const mounts = new Map<string, Mount>();

/** Register a mount. Throws on an invalid or already-taken segment. */
export function declareTopLevelMount({
  owner,
  firstParty = true,
  segment,
  handler,
  secretPathSegments,
  maxBodyBytes,
}: {
  /** The plugin that mounts it. */
  owner: string;
  /** False for an installed plugin: its segments carry its plugin id. */
  firstParty?: boolean;
  segment: string;
  handler: HttpHandler;
  secretPathSegments: number;
  maxBodyBytes?: number;
}): void {
  if (!SEGMENT_PATTERN.test(segment)) {
    throw pluginError({ code: "CSP506", message: `Plugin '${owner}': invalid top-level handler segment: "${segment}" (expected a single lowercase path segment)` });
  }
  if (!firstParty && !segment.startsWith(`${owner}-`)) {
    throw pluginError({ code: "CSP506", message: `Plugin '${owner}' cannot mount "/api/${segment}": a top-level segment of an installed plugin starts with "${owner}-". Rename it to "${owner}-${segment}", or serve it under "/api/${owner}/" without \`mount\`.` });
  }
  const taken = mounts.get(segment);
  if (taken) {
    throw pluginError({ code: "CSP506", message: `Top-level handler segment "${segment}" is already registered by plugin '${taken.owner}', so plugin '${owner}' cannot mount it. Choose another segment.` });
  }
  if (
    maxBodyBytes !== undefined &&
    (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1)
  ) {
    throw pluginError({ code: "CSP506", message: `Plugin '${owner}': maxBodyBytes must be a positive integer, got ${maxBodyBytes}.` });
  }
  mounts.set(segment, {
    owner,
    handler,
    secretPathSegments,
    ...(maxBodyBytes === undefined ? {} : { maxBodyBytes }),
  });
}

/**
 * The body limit a top-level mount declared for `pathname`, or undefined when
 * the path is not under a mount (or the mount declared none). Unlike the plugin
 * handler limits this may be LOWER than the platform default: a token endpoint
 * accepts a few KB, not what a procedure does.
 */
export function topLevelBodyLimit({
  pathname,
  isPluginId,
}: {
  pathname: string;
  isPluginId: (id: string) => boolean;
}): number | undefined {
  if (!pathname.startsWith("/api/")) return undefined;
  const segment = pathname.split("/")[2] ?? "";
  if (isPluginId(segment)) return undefined;
  return mounts.get(segment)?.maxBodyBytes;
}

/** Forget the mounts of a plugin that left this process. */
export function removeTopLevelMountsOf({ owner }: { owner: string }): void {
  for (const [segment, mount] of mounts) {
    if (mount.owner === owner) mounts.delete(segment);
  }
}

/** Test seam: forget every declared mount. */
export function resetTopLevelMounts(): void {
  mounts.clear();
}

/**
 * Replace the secret path segments of a top-level mount with `[redacted]` so a
 * URL-embedded token never reaches a log line. Any other path is returned
 * untouched. Pure over the declared mounts.
 */
export function redactTopLevelPath({ pathname }: { pathname: string }): string {
  if (!pathname.startsWith("/api/")) return pathname;
  const parts = pathname.split("/");
  // ["", "api", segment, ...rest]
  const count = mounts.get(parts[2] ?? "")?.secretPathSegments ?? 0;
  if (count === 0) return pathname;
  for (let i = 3; i < parts.length && i < 3 + count; i++) {
    if (parts[i] !== "") parts[i] = REDACTED_PATH_SEGMENT;
  }
  return parts.join("/");
}

/**
 * The handler for a request whose first `/api/` segment is a registered
 * top-level mount AND not a plugin id. `isPluginId` is injected so a plugin
 * always wins over a same-named mount.
 */
export function matchTopLevelHandler({
  pathname,
  isPluginId,
}: {
  pathname: string;
  isPluginId: (id: string) => boolean;
}): HttpHandler | undefined {
  if (!pathname.startsWith("/api/")) return undefined;
  const segment = pathname.split("/")[2] ?? "";
  const mount = mounts.get(segment);
  if (!mount || isPluginId(segment)) return undefined;
  return mount.handler;
}
