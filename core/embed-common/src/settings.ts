import { defineSettingsPage } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";
import { embedContract } from "./rpc-contract";

/**
 * Settings > Organization > Embeds (`/settings/embeds`): the admin toggles for
 * which host surfaces show embed widgets and which widgets are off on each
 * surface. One definition, read by the settings UI, the command palette and
 * `command.findSettings`.
 *
 * The section gate is the contract procedure that WRITES (change-level), so a
 * caller who may not change the toggles never sees the page; the write carries
 * the `embed.widget.manage` rule.
 */
export const embedSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "embeds",
  group: "organization",
  label: "Embeds",
  description:
    "Choose which widgets each host surface (entity sections, entity cards, the home page) shows.",
  icon: "LayoutGrid",
  keywords: ["widgets", "backstage", "surfaces", "embed", "home page"],
  order: 30,
  sections: [
    {
      id: "surfaces",
      label: "Surfaces",
      description:
        "Turn a surface on or off, and switch individual widgets off on it. New widgets are on by default.",
      keywords: ["entity section", "entity card", "home page", "widgets"],
      gate: { procedure: embedContract.setSurfaces },
      aiTools: [
        "embed.listWidgetTypes",
        "embed.getSurfaces",
        "embed.setSurfaces",
      ],
    },
  ],
});
