import type {
  ManifestEntry,
  PackageSpec,
} from "@checkstack/script-packages-common";
import type { Resolver } from "./install-service";
import type { InstallStateStore } from "./install-state-store";
import { readBunLock } from "./parse-bun-lock";

const changedSinceInstall = () =>
  new Error(
    "The allowed packages were changed after the last installation. Click Install now to install them.",
  );

/**
 * The packages an admin installed, for resolving the same set again. A change
 * of the allowlist that nobody installed must not go live by a repair.
 *
 * Without a stored lockfile the installed set is only known while every
 * enabled entry of the allowlist is installed in its version and no disabled
 * one is. A removed entry leaves no trace here: {@link repairResolver} finds it.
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
    allowed.some(
      ({ name, version, enabled }) =>
        installed.has(`${name}@${version}`) !== enabled,
    )
  ) {
    throw changedSinceInstall();
  }
  return enabled;
}

/**
 * The resolver of a repair. Without a stored lockfile it refuses a result that
 * misses a package by name: an admin took it off the allowlist and did not
 * install since, so scripts still use it.
 */
export function repairResolver({
  resolver,
  installState,
}: {
  resolver: Resolver;
  installState: Pick<InstallStateStore, "load">;
}): Resolver {
  return {
    resolve: async (input) => {
      const resolution = await resolver.resolve(input);
      const { bunLock, manifest } = await installState.load();
      const names = new Set(resolution.packages.map(({ entry }) => entry.name));
      if (bunLock === null && manifest.some(({ name }) => !names.has(name))) {
        throw changedSinceInstall();
      }
      return resolution;
    },
  };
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
