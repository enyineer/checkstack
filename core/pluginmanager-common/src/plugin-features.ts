import type { InstalledPlugin } from "./schemas";

const PACKAGE_SCOPE = "@checkstack/";
const PACKAGE_SUFFIX = /-(backend|frontend|common)$/;

/**
 * The plugin id behind a package name: `@checkstack/healthcheck-http-backend`
 * is plugin `healthcheck-http`. A backend, its frontend and its common package
 * all share one plugin id, which is what lets the UI show them as ONE feature.
 */
export function pluginIdFromPackageName({ name }: { name: string }): string {
  const bare = name.startsWith(PACKAGE_SCOPE) ? name.slice(PACKAGE_SCOPE.length) : name;
  return bare.replace(PACKAGE_SUFFIX, "");
}

/** One feature in a plugin list: every package of one plugin id, under one name. */
export interface PluginFeature<TPackage extends { name: string; version: string }> {
  pluginId: string;
  /** The product name the plugin declares ("Health checks"); never a package name. */
  title: string;
  packages: TPackage[];
  /** The version shared by the packages (the first package's, when they differ). */
  version: string;
}

/**
 * Sentence-case fallback for a plugin that declares no title. Only a plugin
 * installed from outside this repository can lack one (a first-party title is
 * required by the build), and such a package was named by the person who
 * installed it.
 */
function fallbackTitle({ pluginId }: { pluginId: string }): string {
  const words = pluginId.replace(/^@[^/]+\//, "").split("-").filter(Boolean);
  const [first = "", ...rest] = words;
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(" ");
}

/**
 * Group packages into features by plugin id and name each by its declared
 * title. Pure, so the Plugins page and the About page cannot drift: neither
 * may print a package name where a product name belongs.
 */
export function groupPackagesByFeature<
  TPackage extends { name: string; version: string },
>({
  packages,
  titles,
}: {
  packages: readonly TPackage[];
  titles: Readonly<Record<string, string>>;
}): PluginFeature<TPackage>[] {
  const byId = new Map<string, TPackage[]>();
  for (const pkg of packages) {
    const pluginId = pluginIdFromPackageName({ name: pkg.name });
    byId.set(pluginId, [...(byId.get(pluginId) ?? []), pkg]);
  }
  return [...byId].map(([pluginId, grouped]) => ({
    pluginId,
    title: titles[pluginId] ?? fallbackTitle({ pluginId }),
    packages: grouped,
    version: grouped[0]?.version ?? "",
  }));
}

/** Where a plugin comes from, in words: bundled with the release or added by an admin. */
export function pluginOriginLabel({
  installedByYou,
}: {
  installedByYou: boolean;
}): "Built in" | "Installed by you" {
  return installedByYou ? "Installed by you" : "Built in";
}

/** The plugin types a feature spans, for a details line ("Server, interface"). */
export function packageKindLabel({
  type,
}: {
  type: InstalledPlugin["type"];
}): string {
  switch (type) {
    case "backend": {
      return "Server";
    }
    case "frontend": {
      return "Interface";
    }
    default: {
      return "Shared";
    }
  }
}
