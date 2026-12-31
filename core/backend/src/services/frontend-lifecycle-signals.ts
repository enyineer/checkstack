import { hasFrontendPart } from "@checkstack/common/host";

/** The slice of a `plugins` row that decides whether a browser must react. */
export interface PluginPackageRow {
  name: string;
  type: string;
  isUninstallable: boolean;
}

/** A frontend-lifecycle signal to broadcast, by kind. */
export type FrontendLifecycleSignal = {
  kind: "installed" | "deregistered";
  packageName: string;
};

/**
 * Whether a package is a runtime-installed frontend remote: a `frontend`
 * package of a bundle or a single-package `plugin`. Monorepo-local plugins
 * (`isUninstallable: false`) are bundled into the host and never loaded as
 * remotes. The decision comes from the shared `plugins` row (never a name
 * suffix or pod-local state), so every pod computes the same answer.
 */
export function hasFrontendRemote({
  row,
}: {
  row: Pick<PluginPackageRow, "type" | "isUninstallable">;
}): boolean {
  return row.isUninstallable && hasFrontendPart({ type: row.type });
}

/**
 * Maps a `pluginInstalled` / `pluginDeregistered` hook payload to the browser
 * signal to broadcast, or `undefined` for backend-only and common packages.
 */
export function frontendSignalForHook({
  kind,
  packageName,
  hasFrontendRemote: remote,
}: {
  kind: FrontendLifecycleSignal["kind"];
  packageName: string;
  hasFrontendRemote?: boolean;
}): FrontendLifecycleSignal | undefined {
  if (remote !== true) return undefined;
  return { kind, packageName };
}

/**
 * The signals one install or uninstall produces across all packages of a
 * plugin (single package, three-package bundle, backend-only, ...). Exactly the
 * packages with a frontend remote signal, each by its own package name.
 */
export function planFrontendSignals({
  kind,
  packages,
}: {
  kind: FrontendLifecycleSignal["kind"];
  packages: PluginPackageRow[];
}): FrontendLifecycleSignal[] {
  return packages.flatMap((row) => {
    const signal = frontendSignalForHook({
      kind,
      packageName: row.name,
      hasFrontendRemote: hasFrontendRemote({ row }),
    });
    return signal ? [signal] : [];
  });
}
