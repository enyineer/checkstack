import { defineSettingsSection } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Settings > Personal > Appearance > Tips: replay the in-app coaching tips.
 * Contributed to the theme plugin's `appearance` page by id.
 */
export const tipsAppearanceSection = defineSettingsSection({
  pageId: "appearance",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "tips",
    label: "Tips",
    description: "Show the in-app tips you dismissed again.",
    keywords: ["onboarding", "help", "show tips again", "coaching"],
    gate: { requiresAuth: true },
    aiTools: ["tips.listDismissed", "tips.reset"],
    order: 3,
  },
});
