import { pluginError } from "@checkstack/common/host";
import type { FrontendPlugin } from "@checkstack/frontend-api";

/**
 * Whether `candidate` has the shape of a {@link FrontendPlugin}: metadata with
 * a plugin id, and at least one frontend-specific property. A plugin may
 * contribute ONLY settings (the cache plugin's section on Queue and cache) or
 * only legacy redirects, so those count too.
 */
export function isFrontendPlugin(
  candidate: unknown,
): candidate is FrontendPlugin {
  if (typeof candidate !== "object" || candidate === null) return false;

  const p = candidate as Record<string, unknown>;

  if (typeof p.metadata !== "object" || p.metadata === null) return false;
  const metadata = p.metadata as Record<string, unknown>;
  if (typeof metadata.pluginId !== "string") return false;

  return (
    "extensions" in p ||
    "routes" in p ||
    "apis" in p ||
    "settings" in p ||
    "redirects" in p
  );
}

/**
 * The plugin a module exposes. The contract, in order:
 *  1. the `default` export, when it is a plugin (what `createFrontendPlugin`
 *     scaffolds produce);
 *  2. otherwise the ONE named export that is a plugin.
 * A module with no plugin, or with several named plugin exports and no default,
 * is an error: picking "the first one" would depend on export order.
 *
 * @throws when the module exposes no plugin or an ambiguous set
 */
export function pickPluginExport({
  mod,
  label,
}: {
  mod: unknown;
  label: string;
}): FrontendPlugin {
  if (typeof mod !== "object" || mod === null) {
    throw pluginError({
      code: "CSP101",
      message: `${label} does not export a frontend plugin.`,
    });
  }
  const exports = mod as Record<string, unknown>;
  if (isFrontendPlugin(exports.default)) return exports.default;
  const named = Object.entries(exports).filter(
    (entry): entry is [string, FrontendPlugin] => isFrontendPlugin(entry[1]),
  );
  if (named.length === 1) return named[0][1];
  if (named.length === 0) {
    throw pluginError({
      code: "CSP101",
      message: `${label} exports no FrontendPlugin: export one with \`export default createFrontendPlugin({...})\`.`,
    });
  }
  throw pluginError({
      code: "CSP101",
      message: `${label} exports ${named.length} frontend plugins (${named
      .map(([name]) => name)
      .join(", ")}) and no default: make one of them \`export default\`.`,
    });
}
