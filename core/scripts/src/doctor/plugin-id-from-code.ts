import fs from "node:fs";
import path from "node:path";
import type { PluginPackageType } from "@checkstack/common";
import { ENTRY_POINT_BY_TYPE, pluginIdsInModule } from "./manifest";

/**
 * The plugin id a package's CODE declares (`pluginMetadata`, or the plugin
 * created with `createBackendPlugin` / `createFrontendPlugin`), read by loading
 * the package's entry module. `undefined` when the entry is missing, fails to
 * load, or declares no id or more than one. `plugin-pack` writes this into the
 * packed `package.json`, so the id lives in code once.
 */
export async function readPluginIdFromCode({
  pkgDir,
  type,
}: {
  pkgDir: string;
  type: PluginPackageType;
}): Promise<string | undefined> {
  const entry = path.join(pkgDir, ENTRY_POINT_BY_TYPE[type]);
  if (!fs.existsSync(entry)) return undefined;
  try {
    const ids = new Set(
      pluginIdsInModule({
        module: (await import(entry)) as Record<string, unknown>,
      }),
    );
    return ids.size === 1 ? [...ids][0] : undefined;
  } catch {
    return undefined;
  }
}
