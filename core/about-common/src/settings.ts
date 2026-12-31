import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Settings > About this installation (`/settings/about`).
 *
 * One page for what this installation is. This plugin owns the page and its
 * first tab (version and plugins, for everyone); the updates and usage
 * reporting plugins contribute their tabs by the page id `about`.
 */
export const aboutSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "about",
  group: "installation",
  label: "About this installation",
  description: "The version you run, its updates and its usage reports.",
  icon: "Info",
  routes: { page: "page", section: "section", legacy: ["/about"] },
  keywords: ["version", "release", "plugins", "about"],
  sections: [
    {
      id: "version",
      label: "About",
      description: "The release you run, the plugins you installed and the license.",
      keywords: ["version", "plugins", "license"],
      gate: { public: true },
    },
  ],
});
