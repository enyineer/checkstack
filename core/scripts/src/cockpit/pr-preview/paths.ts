import path from "node:path";
import {
  devStatePaths,
  type DevStatePaths,
} from "@checkstack/backend-api/dev-state";

/** Root of the PR-preview scratch area (gitignored `.dev/`). */
export function previewRoot(repoRoot: string): string {
  return path.join(repoRoot, ".dev", "pr-preview");
}

/** The merged worktree path used by the preview instance. */
export function worktreePath(repoRoot: string): string {
  return path.join(previewRoot(repoRoot), "worktree");
}

/**
 * The preview instance's state folders (script-package store and runtime
 * plugins), keyed by the PRIMARY checkout and the preview namespace. They live
 * in the user cache, outside every checkout, so they survive worktree
 * recreation and installing a plugin in the preview does not stall either Vite
 * dev server. The dev instance's own folders are `devStatePaths` with the empty
 * namespace (see `core/backend/src/dev.ts`).
 */
export function previewStatePaths({
  repoRoot,
  namespace,
}: {
  repoRoot: string;
  namespace: string;
}): DevStatePaths {
  return devStatePaths({ repoRoot, namespace });
}

/** The dev instance's script-package store, the preview's seed source. */
export function devScriptPackagesDir(repoRoot: string): string {
  return path.join(
    devStatePaths({ repoRoot, namespace: "" }).dataDir,
    "script-packages",
  );
}
