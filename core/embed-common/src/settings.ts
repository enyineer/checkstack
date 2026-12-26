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
    "Choose which widgets appear on the tab and the status card of Backstage components and on the home page.",
  icon: "Puzzle",
  keywords: ["widgets", "backstage", "surfaces", "embed", "home page"],
  order: 30,
  sections: [
    {
      id: "surfaces",
      label: "Where widgets appear",
      description:
        "Turn a place on or off, and hide individual widgets there. New widgets show up automatically.",
      keywords: ["backstage tab", "backstage card", "component page", "entity tab", "entity card", "home page", "widgets"],
      gate: { procedure: embedContract.setSurfaces },
      aiTools: [
        "embed.listWidgetTypes",
        "embed.getSurfaces",
        "embed.setSurfaces",
      ],
    },
  ],
});
