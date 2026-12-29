import type {
  ManifestEntry,
  PackageSpec,
} from "@checkstack/script-packages-common";
import type { InstallStateStore } from "./install-state-store";
import { readBunLock } from "./parse-bun-lock";

/**
 * The packages an admin installed, for resolving the same set again. A change
 * of the allowlist that nobody installed must not go live by a repair.
 *
 * Without a stored lockfile the installed set is only known while every
 * enabled entry of the allowlist is installed in its version.
 */
export function installedPackages({
  bunLock,
  manifest,
  allowed,
}: {
  bunLock: string | null;
  manifest: ManifestEntry[];
  allowed: PackageSpec[];
}): PackageSpec[] {
  if (bunLock !== null) {
    return Object.entries(readBunLock(bunLock).dependencies).map(
      ([name, version]) => ({ name, version, enabled: true }),
    );
  }
  const installed = new Set(
    manifest.map(({ name, version }) => `${name}@${version}`),
  );
  const enabled = allowed.filter((entry) => entry.enabled);
  if (
    enabled.length === 0 ||
    enabled.some(({ name, version }) => !installed.has(`${name}@${version}`))
  ) {
    throw new Error(
      "The allowed packages were changed after the last installation. Click Install now to install them.",
    );
  }
  return enabled;
}

/**
 * The install state as a repair sees it: only a success is recorded. A failed
 * repair must not look like a failed installation, which the next start tries
 * again with the current allowlist.
 */
export function repairState(state: InstallStateStore): InstallStateStore {
  return {
    ...state,
    setInstalling: async () => {},
    setError: async () => {},
  };
}
