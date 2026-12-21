import {
  packageKindLabel,
  pluginOriginLabel,
  type InstalledPlugin,
  type PluginFeature,
} from "@checkstack/pluginmanager-common";

type Feature = PluginFeature<InstalledPlugin>;

/** A feature the admin installed at runtime (any of its packages can be removed). */
export function isInstalledByYou(feature: Feature): boolean {
  return feature.packages.some((p) => p.isUninstallable);
}

/** "Built in" or "Installed by you": a kind, not a health state. */
export function originOf(feature: Feature): "Built in" | "Installed by you" {
  return pluginOriginLabel({ installedByYou: isInstalledByYou(feature) });
}

/**
 * The package whose removal uninstalls the feature (the primary package of a
 * runtime-installed bundle). A built-in feature has none: it ships with the
 * release.
 */
export function removablePackage(feature: Feature): InstalledPlugin | undefined {
  const removable = feature.packages.filter((p) => p.isUninstallable);
  return removable.find((p) => p.isPrimary) ?? removable[0];
}

/** Whether any row offers an action, so an all-empty Actions column is not drawn. */
export function anyAction(features: readonly Feature[]): boolean {
  return features.some((f) => removablePackage(f) !== undefined);
}

/** One line per package for the details disclosure: "Server package, v1.2.0". */
export function packageDetailLines(
  feature: Feature,
): Array<{ name: string; kind: string; version: string }> {
  return feature.packages.map((p) => ({
    name: p.name,
    kind: packageKindLabel({ type: p.type }),
    version: p.version,
  }));
}
