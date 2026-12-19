import { pluginMetadata } from "./plugin-metadata";

/**
 * The widget-id namespace aliases: the ONLY cases where a plugin may register a
 * widget type under a namespace other than its own plugin id.
 *
 * Widget type ids are persisted in page layouts as `<namespace>.<id>`. Before
 * the domain plugins contributed their own widgets, the status-page plugin
 * owned them, so existing pages store `statuspage.incidents`, ... Those ids
 * cannot change without rewriting every saved layout, so the owning plugins
 * keep the old namespace through an alias. An alias is an explicit, reviewed
 * entry here: `<namespace> -> plugin ids allowed to contribute under it`. A
 * plugin that claims a namespace it is not listed for fails registration, so a
 * third party cannot squat `statuspage.*` or impersonate another plugin.
 */
export const WIDGET_ID_NAMESPACE_ALIASES: Readonly<
  Record<string, readonly string[]>
> = {
  [pluginMetadata.pluginId]: ["healthcheck", "incident", "maintenance"],
};

/** Whether `pluginId` may register widget ids under the foreign `namespace`. */
export function isWidgetNamespaceAliasAllowed({
  namespace,
  pluginId,
}: {
  namespace: string;
  pluginId: string;
}): boolean {
  return WIDGET_ID_NAMESPACE_ALIASES[namespace]?.includes(pluginId) ?? false;
}
