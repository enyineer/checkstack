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
  // The feature name, shown as the capability group heading in Settings > Teams
  // and access. Never "Issues": the glossary calls these "problems", and a
  // "Problems" plugin already owns its own group.
  title: "Triage",
});
