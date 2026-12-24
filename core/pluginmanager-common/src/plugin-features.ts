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

/** What a package must say about itself to be listed under its plugin. */
export interface FeaturePackage {
  name: string;
  version: string;
  type: InstalledPlugin["type"];
  /** True for a package an administrator installed, false for a built-in one. */
  isUninstallable: boolean;
  metadata?: { checkstack?: { pluginId?: string } };
}

/** One plugin in a list: all its packages, under one name and one version. */
export interface PluginFeature<TPackage extends FeaturePackage> {
  pluginId: string;
  /** The product name the plugin declares ("Health checks"); never a package name. */
  title: string;
  packages: TPackage[];
  /** An administrator installed it; otherwise it is part of the Checkstack release. */
  installedByYou: boolean;
  /**
   * The ONE version to show, the same on every page: the Checkstack release for
   * a built-in plugin, the version of the server package for an installed one.
   * Absent when nobody set a real one (never "0.0.0").
   */
  version: string | undefined;
}

/**
 * The name to show for a plugin: its declared title, else a sentence-case name
 * from its id. Only a plugin installed from outside this repository can lack a
 * title (a built-in one is required by the build), or be so new that the
 * platform has not loaded it yet.
 */
export function pluginTitle({
  packageName,
  declaredPluginId,
  titles,
}: {
  packageName: string;
  /** `checkstack.pluginId` of the package, when it has one. */
  declaredPluginId?: string;
  /** Titles by plugin id. */
  titles: Readonly<Record<string, string>>;
}): string {
  const derived = pluginIdFromPackageName({ name: packageName });
  const declared =
    declaredPluginId === undefined ? undefined : titles[declaredPluginId];
  const title = declared ?? titles[derived];
  if (title !== undefined) return title;
  const words = (declaredPluginId ?? derived)
    .replace(/^@[^/]+\//, "")
    .split("-")
    .filter(Boolean);
  const [first = "", ...rest] = words;
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(" ");
}

/** A version somebody chose: not missing, unreadable or the "0.0.0" of an unpublished package. */
function realVersion(version: string | undefined): string | undefined {
  return version === undefined || ["", "unknown", "0.0.0"].includes(version)
    ? undefined
    : version;
}

/** How a version is written everywhere: "v1.2.0". `undefined` when there is none to show. */
export function versionText({
  version,
}: {
  version: string | undefined;
}): string | undefined {
  const real = realVersion(version);
  return real === undefined ? undefined : `v${real}`;
}

/** The package whose version stands for the plugin: the one that runs on the server. */
const VERSION_ORDER: readonly InstalledPlugin["type"][] = [
  "backend",
  "plugin",
  "frontend",
  "common",
];

function versionOfPackages(packages: readonly FeaturePackage[]): string | undefined {
  const rank = ({ type }: FeaturePackage) => {
    const index = VERSION_ORDER.indexOf(type);
    return index === -1 ? VERSION_ORDER.length : index;
  };
  return packages
    .toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
    .map((pkg) => realVersion(pkg.version))
    .find((version) => version !== undefined);
}

/** The id a group of packages declares, else the one their name gives. */
function idOfGroup({
  derived,
  packages,
}: {
  derived: string;
  packages: readonly FeaturePackage[];
}): string {
  for (const { metadata } of packages) {
    if (metadata?.checkstack?.pluginId) return metadata.checkstack.pluginId;
  }
  return derived;
}

/**
 * Group packages into plugins and give each its name and its version. Pure and
 * independent of the order of the packages, so no two pages can show the same
 * plugin differently, and none prints a package name where a product name
 * belongs.
 */
export function groupPackagesByFeature<TPackage extends FeaturePackage>({
  packages,
  titles,
  releaseVersion,
}: {
  packages: readonly TPackage[];
  titles: Readonly<Record<string, string>>;
  /** The running Checkstack release: the version of every built-in plugin. */
  releaseVersion: string | undefined;
}): PluginFeature<TPackage>[] {
  const groups = Map.groupBy(packages, ({ name }) => pluginIdFromPackageName({ name }));
  // An installed package may claim the id of a built-in plugin (it does not run
  // then). It must not appear under the built-in plugin's name.
  const builtInIds = new Set(
    [...groups].flatMap(([id, grouped]) =>
      grouped.some((pkg) => pkg.isUninstallable) ? [] : [id],
    ),
  );
  return [...groups].map(([derived, grouped]) => {
    const installed = grouped.filter((pkg) => pkg.isUninstallable);
    const installedByYou = installed.length > 0;
    const declared = idOfGroup({ derived, packages: grouped });
    const pluginId =
      installedByYou && builtInIds.has(declared) ? derived : declared;
    return {
      pluginId,
      title: pluginTitle({
        packageName: grouped[0]?.name ?? derived,
        declaredPluginId: pluginId,
        titles,
      }),
      packages: grouped,
      installedByYou,
      version: installedByYou
        ? versionOfPackages(installed)
        : realVersion(releaseVersion),
    };
  });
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
    case "plugin": {
      return "Server and interface";
    }
    default: {
      return "Shared";
    }
  }
}
