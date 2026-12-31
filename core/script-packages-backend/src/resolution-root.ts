import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import type {
  ScriptPackageRoot,
  ScriptPackageRootService,
} from "@checkstack/script-packages-backend-api";
import { storePaths } from "./data-dir";
import { readCurrentTarget } from "./atomic-symlink";
import { packageSync, type PackageSync } from "./package-sync";

async function symlinkResolvesToTree(currentPath: string): Promise<boolean> {
  // `current` is a symlink to `trees/<hash>`; require it to resolve to a
  // real dir with a node_modules so we never point the runner at a
  // half-built / missing tree.
  const target = await readCurrentTarget(currentPath);
  if (!target) return false;
  const resolved = path.isAbsolute(target)
    ? target
    : path.join(path.dirname(currentPath), target);
  try {
    const info = await stat(path.join(resolved, "node_modules"));
    return info.isDirectory();
  } catch {
    return false;
  }
}

/**
 * Decide the resolution-root status for a script execution on this host.
 *
 * @param desiredLockfileHash the install state's desired hash (null = no
 *   packages configured).
 * @param storeRoot the package-store root (`<dataDir>/script-packages`),
 *   identical shape on core and satellites.
 * @param hostLabel "central backend" | "satellite" — woven into the
 *   not-ready error so operators know which host to look at.
 */
export async function resolveResolutionRoot({
  desiredLockfileHash,
  storeRoot,
  hostLabel = "central backend",
  sync = packageSync,
}: {
  desiredLockfileHash: string | null;
  storeRoot: string;
  hostLabel?: string;
  sync?: Pick<PackageSync, "settled">;
}): Promise<ScriptPackageRoot> {
  const args = { desiredLockfileHash, storeRoot, hostLabel };
  const status = await readResolutionRoot(args);
  if (status.mode !== "notReady") return status;
  await sync.settled();
  return readResolutionRoot(args);
}

async function readResolutionRoot({
  desiredLockfileHash,
  storeRoot,
  hostLabel,
}: {
  desiredLockfileHash: string | null;
  storeRoot: string;
  hostLabel: string;
}): Promise<ScriptPackageRoot> {
  if (desiredLockfileHash === null) {
    return { mode: "none" };
  }
  const paths = storePaths(storeRoot);
  const currentHash = await readCurrentTarget(paths.current).then((target) =>
    target ? path.basename(target) : undefined,
  );
  if (
    currentHash === desiredLockfileHash &&
    (await symlinkResolvesToTree(paths.current))
  ) {
    // The tree itself, not the `current` link: a run that started on it keeps
    // it when a new install moves the link.
    return { mode: "ready", root: await realpath(paths.current) };
  }
  return {
    mode: "notReady",
    reason: `npm packages not ready on this ${hostLabel} (expected ${desiredLockfileHash}${
      currentHash ? `, have ${currentHash}` : ", none materialized"
    }). The package set is still syncing; retry shortly.`,
  };
}

/**
 * Filesystem-only resolution: returns `ready` when `<store>/current`
 * resolves to a materialized tree, else `none`. Host-agnostic and needs no
 * DB / RPC / desired-hash, so it works on satellites (which have no script-
 * packages RPC) as well as core. Execution safety does NOT depend on the
 * `notReady` distinction: the runner always disables Bun auto-install, so a
 * missing package errors regardless. This resolver simply points the runner
 * at the synced tree when one exists. Without one it waits for a sync in
 * progress first, so a check that is due right after a start finds its packages.
 */
export async function resolveResolutionRootFromStore(
  storeRoot: string,
  sync: Pick<PackageSync, "settled"> = packageSync,
): Promise<ScriptPackageRoot> {
  const paths = storePaths(storeRoot);
  if (!(await symlinkResolvesToTree(paths.current))) await sync.settled();
  if (await symlinkResolvesToTree(paths.current)) {
    return { mode: "ready", root: await realpath(paths.current) };
  }
  return { mode: "none" };
}

/**
 * The {@link ScriptPackageRootService} of one host. `configuredHash` answers
 * with the lockfile hash an admin configured, `null` for "no packages" and
 * `undefined` when this host has not been told yet (a satellite before its
 * first sync message), which falls back to the installed tree.
 */
export function createScriptPackageRootService({
  storeRoot,
  hostLabel,
  configuredHash,
  sync = packageSync,
}: {
  storeRoot: string;
  hostLabel: string;
  configuredHash: () => Promise<string | null | undefined>;
  sync?: Pick<PackageSync, "settled">;
}): ScriptPackageRootService {
  return {
    async resolve({ set }) {
      const hash = set === "configured" ? await configuredHash() : undefined;
      return hash === undefined
        ? resolveResolutionRootFromStore(storeRoot, sync)
        : resolveResolutionRoot({
            desiredLockfileHash: hash,
            storeRoot,
            hostLabel,
            sync,
          });
    },
  };
}
