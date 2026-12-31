import fs from "node:fs";
import path from "node:path";
import { type PluginPackageType } from "@checkstack/common";
import { PLUGIN_PARTS } from "@checkstack/common/host";
import {
  ENTRY_POINT_BY_TYPE,
  pluginIdsInModule,
  pluginPartEntries,
} from "./manifest";

async function idsInFile({ file }: { file: string }): Promise<string[]> {
  if (!fs.existsSync(file)) return [];
  try {
    return pluginIdsInModule({
      module: (await import(file)) as Record<string, unknown>,
    });
  } catch {
    return [];
  }
}

/**
 * The plugin id a package's CODE declares (`pluginMetadata`, or the plugin
 * created with `createBackendPlugin` / `createFrontendPlugin`), read by loading
 * the package's entry module (all three entry points of a single-package
 * plugin). `undefined` when the entry is missing, fails to load, or declares no
 * id or more than one. `plugin-pack` writes this into the packed
 * `package.json`, so the id lives in code once.
 */
export async function readPluginIdFromCode({
  pkgDir,
  type,
}: {
  pkgDir: string;
  type: PluginPackageType;
}): Promise<string | undefined> {
  const files =
    type === "plugin"
      ? (() => {
          const entries = pluginPartEntries({
            pkg: JSON.parse(
              fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"),
            ) as Record<string, unknown>,
          });
          return PLUGIN_PARTS.map((part) => path.join(pkgDir, entries[part]));
        })()
      : [path.join(pkgDir, ENTRY_POINT_BY_TYPE[type])];
  const ids = new Set<string>();
  for (const file of files) {
    for (const id of await idsInFile({ file })) ids.add(id);
  }
  return ids.size === 1 ? [...ids][0] : undefined;
}
