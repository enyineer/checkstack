import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the triage platform plugin.
 *
 * Triage owns the cross-system "what needs attention" contract: domain plugins
 * contribute issue sources, scope providers and task sources; triage merges,
 * dedupes, folds and gates them per principal. It imports no domain package.
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "triage",
  title: "Issues",
});
