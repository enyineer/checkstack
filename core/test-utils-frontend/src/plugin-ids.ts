import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * The plugin ids this checkout ships, read from every
 * `plugin-metadata.ts` (`pluginId: "..."`). The E2E id-leak scanner turns them
 * into the `<pluginId>.<slug>` pattern (`definitionIdPattern`), so a raw
 * collector, strategy, trigger or problem-kind id shown on a page fails the test.
 */
export function shippedPluginIds({ root }: { root: string }): string[] {
  const ids: string[] = [];
  for (const group of ["core", "plugins"]) {
    let packages: string[];
    try {
      packages = readdirSync(path.join(root, group));
    } catch {
      continue;
    }
    for (const name of packages) {
      try {
        const source = readFileSync(
          path.join(root, group, name, "src", "plugin-metadata.ts"),
          "utf8",
        );
        const match = /pluginId:\s*"([^"]+)"/.exec(source);
        if (match?.[1]) ids.push(match[1]);
      } catch {
        // Not every package declares plugin metadata.
      }
    }
  }
  return ids;
}
