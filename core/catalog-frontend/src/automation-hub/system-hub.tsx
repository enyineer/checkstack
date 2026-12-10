import { extensionScope } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemTabIds,
  defineSystemTab,
} from "@checkstack/catalog-common";
import {
  AutomationApi,
  automationAccess,
  automationRoutes,
} from "@checkstack/automation-common";
import { automationsForSystemHref } from "@checkstack/automation-frontend";
import { automationsTabState, systemRunsQueryInput } from "./system-hub.logic";

const ext = extensionScope({ pluginId: "catalog", idPrefix: "automation" });


/**
 * Every system hub contribution of the automation plugin: the Automations tab
 * (shown only when an automation ran for the system; not configurable, since
 * automations are not authored per system).
 */
export const automationSystemHubExtensions = [
  // Badge: the same query (and key) the tab body issues.
  defineSystemTab({
    scope: ext,
    extensionId: "system-tab.automations",
    id: SystemTabIds.automations,
    label: "Automations",
    order: 90,
    source: {
      api: AutomationApi,
      procedure: "listRunsForSystem",
      input: ({ systemId }) => systemRunsQueryInput({ systemId }),
      state: ({ data, loading }) =>
        automationsTabState({ automations: data?.automations, loading }),
    },
    load: () =>
      import("./SystemAutomationsTab").then((m) => ({
        default: m.SystemAutomationsTab,
      })),
    globalLink: ({ systemId, systemName }) => ({
      href: automationsForSystemHref({
        listPath: resolveRoute(automationRoutes.routes.list),
        systemId,
        systemName,
      }),
      label: "View in Automations",
      accessRule: automationAccess.read,
    }),
  }),
];
