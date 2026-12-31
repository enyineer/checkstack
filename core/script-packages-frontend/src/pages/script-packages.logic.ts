import type { InstallState, PackageSpec } from "@checkstack/script-packages-common";

/**
 * Whether nothing is allowed and nothing is installed, so the page shows its
 * first step only. Unknown (loading or failed) is not empty, and neither is a
 * package that was removed from the list but is still installed.
 */
export function nothingToInstall({
  packages,
  state,
}: {
  packages: readonly PackageSpec[] | undefined;
  state: InstallState | undefined;
}): boolean {
  return (
    packages?.length === 0 &&
    state !== undefined &&
    state.totalSizeBytes === 0 &&
    (state.status === "idle" || state.status === "ready")
  );
}
