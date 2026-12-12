import { definePluginMetadata } from "@checkstack/common";

/**
 * Plugin metadata for the embed platform.
 *
 * `embed` is a PLATFORM package: it owns the generic, versioned widget
 * vocabulary and the read procedures any host (Backstage, a dashboard, an
 * external embed) resolves against. Domain plugins contribute widgets to it;
 * it imports no domain package (see `.claude/rules/dependencies.md`).
 */
export const pluginMetadata = definePluginMetadata({
  pluginId: "embed",
  title: "Embeds",
});
