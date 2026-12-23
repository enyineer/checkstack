import { pluginMetadata } from "./plugin-metadata";
import { defineOptionsResolver } from "@checkstack/common";

/**
 * Platform-owned options list the automation editor uses for the `state`
 * condition's `entity` picker (the id of the entity whose live health state
 * the condition reads). The automation editor only looks this reference up in
 * `OptionsResolverSlot`; the plugin that owns those entities (the catalog, for
 * systems) contributes the list. With no contribution the picker falls back to
 * manual id entry.
 */
export const AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER = defineOptionsResolver({
  plugin: pluginMetadata,
  id: "state-entities",
});
