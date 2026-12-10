import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Settings > Personal > Appearance (`/settings/appearance`): theme, density,
 * time zone and motion for the signed-in user. Other plugins contribute sections by
 * page id (the tips plugin adds "Tips").
 */
export const appearanceSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "appearance",
  group: "personal",
  label: "Appearance",
  description: "Theme, density, time zone and motion for your account on every device.",
  icon: "Palette",
  routes: { page: "appearance", section: "appearanceSection" },
  keywords: ["look", "display", "ui"],
  order: 2,
  sections: [
    {
      id: "theme",
      label: "Theme",
      description: "Light, dark, or follow your system.",
      keywords: ["dark mode", "light mode", "auto"],
      gate: { signedIn: true },
      fields: [{ id: "theme", label: "Theme" }],
      aiTools: ["theme.getTheme", "theme.setTheme"],
    },
    {
      id: "density",
      label: "Density",
      description: "Comfortable spacing or compact rows.",
      keywords: ["compact", "comfortable", "rows"],
      gate: { signedIn: true },
      fields: [{ id: "density", label: "Density" }],
      aiTools: ["theme.getUiPreferences", "theme.setUiPreferences"],
      order: 1,
    },
    {
      id: "time-zone",
      label: "Time zone",
      description: "Local time, UTC or a named zone for charts and timestamps.",
      keywords: ["utc", "timezone", "time zone", "local time", "clock"],
      gate: { signedIn: true },
      fields: [{ id: "time-zone", label: "Time zone" }],
      aiTools: ["theme.getUiPreferences", "theme.setUiPreferences"],
      order: 2,
    },
    {
      id: "motion",
      label: "Motion",
      description: "Turn off animations and blurs.",
      keywords: ["reduce motion", "animations", "performance"],
      gate: { signedIn: true },
      fields: [{ id: "reduce-motion", label: "Reduce motion" }],
      aiTools: ["theme.getUiPreferences", "theme.setUiPreferences"],
      order: 3,
    },
  ],
});
