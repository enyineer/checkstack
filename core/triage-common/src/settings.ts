import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { triageContract } from "./rpc-contract";

/**
 * Settings > Organization > Wall links (`/settings/wall-links`). One
 * definition shared by the settings UI, the command palette and
 * `command.findSettings`.
 */
export const wallLinksSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "wall-links",
  group: "organization",
  label: "Wall links",
  description:
    "Anonymous, read-only kiosk links that show Home's wall screen for chosen systems, or one dashboard, on a TV without signing in.",
  icon: "Tv",
  routes: { page: "wallLinks" },
  keywords: ["kiosk", "wall screen", "tv", "anonymous", "share", "token"],
  order: 7,
  sections: [
    {
      id: "links",
      label: "Wall links",
      description:
        "Create a link (shown once), see when each was last used, and revoke links you no longer need.",
      keywords: ["expiry", "expires", "last used", "revoke"],
      gate: { procedure: triageContract.listWallLinks },
      fields: [
        { id: "name", label: "Name" },
        { id: "scope", label: "Systems, teams or dashboard" },
        { id: "expires-in-days", label: "Expires in (days)" },
      ],
      aiTools: ["triage.listWallLinks", "triage.revokeWallLink"],
    },
  ],
});
