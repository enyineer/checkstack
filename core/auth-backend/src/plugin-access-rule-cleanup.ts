/**
 * Access rules are stored as `<pluginId>.<rule>` where `pluginId` is the
 * plugin's `metadata.pluginId` (`widget`), NOT its npm package name
 * (`@acme/widget-backend`). The `pluginDeregistered` hook carries both; only
 * the metadata id prefixes rule ids.
 *
 * Returns the access rules to remove when a package is uninstalled: those
 * prefixed by its metadata plugin id, or none when the package registered no
 * backend plugin (a `common` / `frontend` package, or one that never loaded).
 */
export function selectAccessRulesToRemove<T extends { id: string }>({
  accessRules,
  metadataPluginId,
}: {
  accessRules: readonly T[];
  metadataPluginId: string | undefined;
}): T[] {
  if (!metadataPluginId) return [];
  return accessRules.filter((rule) =>
    rule.id.startsWith(`${metadataPluginId}.`),
  );
}
