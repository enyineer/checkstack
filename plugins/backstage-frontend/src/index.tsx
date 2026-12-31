import {
  createFrontendPlugin,
  defineFieldRenderer,
  extensionScope,
  FieldRendererSlot,
} from "@checkstack/frontend-api";
import {
  backstageGroupTeamsKind,
  backstageLegacyRedirects,
  backstageSettingsPage,
  backstageTeamKind,
  pluginMetadata,
} from "@checkstack/backstage-common";

import { authContract } from "@checkstack/auth-common";
import { GroupTeamsField, TeamField } from "./fields/TeamFields";

const ext = extensionScope({ plugin: pluginMetadata });

const loadPage = () =>
  import("./pages/BackstagePage").then((m) => ({ default: m.BackstagePage }));

/**
 * The Backstage glue frontend: Settings > Organization > Backstage with two
 * tabs. Setup is the admin surface (import preview, team sync, identity
 * matching); Links is the link review, where a system manager sees the
 * components claiming their systems, the suggestions and the rejected list.
 */
export const backstagePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  redirects: [...backstageLegacyRedirects],
  settings: {
    pages: [
      {
        descriptor: backstageSettingsPage,
        sectionLayout: "tabs",
        load: loadPage,
        sectionLoads: { setup: loadPage, links: loadPage },
      },
    ],
  },
  extensions: [
    // The import provider's team settings are picked by name, never typed.
    ext.slot(FieldRendererSlot, {
      id: "field-renderer.team",
      ...defineFieldRenderer({ kind: backstageTeamKind, component: TeamField }),
      reads: [authContract.getTeams],
    }),
    ext.slot(FieldRendererSlot, {
      id: "field-renderer.group-teams",
      ...defineFieldRenderer({ kind: backstageGroupTeamsKind, component: GroupTeamsField }),
      reads: [authContract.getTeams],
    }),
  ],
});

export default backstagePlugin;
