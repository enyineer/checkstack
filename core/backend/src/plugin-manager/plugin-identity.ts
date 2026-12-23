import { type PluginMetadata } from "@checkstack/common";
import { isFirstPartyPackage, pluginError } from "@checkstack/common/host";
import { BUILTIN_PLUGIN_IDS } from "../generated/builtin-plugin-ids";

/**
 * Who owns a plugin id.
 *
 * A plugin id is the key of everything a plugin has: its API path, its access
 * rules, its settings and its Postgres schema. So one id belongs to one npm
 * package. The ids of the plugins built into the platform are taken for good,
 * whether or not this instance loads them; every other id belongs to the
 * package that was installed with it first.
 */
export interface PluginIdOwner {
  pluginId: string;
  /** The npm package, or `undefined` for a built-in id. */
  packageName: string | undefined;
}

const BUILTIN = new Set<string>(BUILTIN_PLUGIN_IDS);

/** Whether the id belongs to the platform. */
export function isBuiltinPluginId({ pluginId }: { pluginId: string }): boolean {
  return BUILTIN.has(pluginId);
}

/**
 * The owner that keeps `packageName` from using `pluginId`, if any. Packages of
 * one bundle (`siblings`) carry the same id and do not clash.
 */
export function findIdOwner({
  pluginId,
  packageName,
  siblings = [],
  installed,
}: {
  pluginId: string;
  packageName: string;
  siblings?: readonly string[];
  /** The runtime-installed packages and their ids. */
  installed: readonly { packageName: string; pluginId: string | undefined }[];
}): PluginIdOwner | undefined {
  if (isBuiltinPluginId({ pluginId })) {
    return { pluginId, packageName: undefined };
  }
  const own = new Set([packageName, ...siblings]);
  const other = installed.find(
    (entry) => entry.pluginId === pluginId && !own.has(entry.packageName),
  );
  return other && { pluginId, packageName: other.packageName };
}

/**
 * Refuse a package that uses, or claims to have used, an id of somebody else. A
 * built-in id in `previousPluginIds` is let through: it is how a plugin gives
 * up an id the platform took, and a built-in plugin's schema is never adopted.
 */
export function assertIdsFree({
  pluginId,
  previousPluginIds,
  packageName,
  siblings,
  installed,
}: {
  pluginId: string;
  previousPluginIds: readonly string[];
} & Omit<Parameters<typeof findIdOwner>[0], "pluginId">): void {
  const former = previousPluginIds.filter((id) => !isBuiltinPluginId({ pluginId: id }));
  for (const id of [pluginId, ...former]) {
    const owner = findIdOwner({ pluginId: id, packageName, siblings, installed });
    if (owner) throw takenIdError({ packageName, owner });
  }
}

/** The refusal of an installed plugin whose id a built-in plugin took over. */
export function displacedError({
  packageName,
  pluginId,
  schema,
}: {
  packageName: string;
  pluginId: string;
  schema: string;
}) {
  return pluginError({
    code: "CSP718",
    message:
      `Plugin package '${packageName}' uses the plugin id '${pluginId}', which now belongs to a built-in plugin. It is not running. ` +
      `Its data was moved to the database schema '${schema}' and nothing was deleted. ` +
      `Upgrade to a version of the plugin with an id of its own (it takes the data back when it lists '${pluginId}' in previousPluginIds), or uninstall it.`,
  });
}

/** The refusal for a taken id, saying who owns it and what to do. */
export function takenIdError({
  packageName,
  owner,
}: {
  packageName: string;
  owner: PluginIdOwner;
}) {
  const { pluginId } = owner;
  return pluginError({
    code: "CSP106",
    message:
      owner.packageName === undefined
        ? `Plugin package '${packageName}' uses the plugin id '${pluginId}', which belongs to a built-in plugin. Choose another id: change pluginId in the plugin's metadata and pack it again.`
        : `Plugin package '${packageName}' uses the plugin id '${pluginId}', which belongs to the installed package '${owner.packageName}'. ` +
          `If this package replaces it, uninstall '${owner.packageName}' first and leave "delete data" off: the new package then takes over its data. Otherwise choose another id.`,
  });
}

/**
 * The metadata the host works with: `firstParty` is decided from HOW the
 * package got here, never from what the plugin claims. A package installed at
 * runtime is third-party whatever its name says, since anybody can put
 * `@checkstack/...` into a tarball.
 */
export function hostPluginMetadata({
  metadata,
  packageName,
  runtimeInstalled,
}: {
  metadata: PluginMetadata;
  packageName: string | undefined;
  runtimeInstalled: boolean;
}): PluginMetadata {
  return {
    ...metadata,
    firstParty:
      !runtimeInstalled &&
      packageName !== undefined &&
      isFirstPartyPackage({ name: packageName }),
  };
}
