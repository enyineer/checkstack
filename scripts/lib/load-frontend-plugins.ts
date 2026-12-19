/**
 * Shared loader for the CI guards that audit frontend plugin descriptors
 * (`check:manage-capabilities`, `check:ia`): imports every
 * `core/*-frontend/src/index.tsx` and `plugins/*-frontend/src/index.tsx` and
 * returns the exported `FrontendPlugin` of each.
 */
import { Glob } from "bun";
import type { FrontendPlugin } from "../../core/frontend-api/src/plugin.ts";

export const FRONTEND_PLUGIN_GLOBS = [
  "core/*-frontend/src/index.tsx",
  "plugins/*-frontend/src/index.tsx",
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** Repo-relative files matching the globs, sorted. */
export async function scanFiles(globs: readonly string[]): Promise<string[]> {
  const files: string[] = [];
  for (const pattern of globs) {
    for await (const file of new Glob(pattern).scan(".")) files.push(file);
  }
  return files.toSorted();
}

/**
 * Import every frontend plugin entry. Import failures are collected (not
 * thrown) so a guard can report all of them at once.
 */
export async function loadFrontendPlugins(): Promise<{
  plugins: FrontendPlugin[];
  errors: string[];
}> {
  const plugins: FrontendPlugin[] = [];
  const errors: string[] = [];
  for (const file of await scanFiles(FRONTEND_PLUGIN_GLOBS)) {
    let mod: Record<string, unknown>;
    try {
      mod = (await import(`../../${file}`)) as Record<string, unknown>;
    } catch (error) {
      errors.push(`${file}: ${(error as Error).message.split("\n")[0]}`);
      continue;
    }
    const plugin = Object.values(mod).find(
      (v): v is FrontendPlugin =>
        isRecord(v) && isRecord(v.metadata) && !!v.metadata.pluginId,
    );
    if (plugin) plugins.push(plugin);
  }
  return { plugins, errors };
}
