import { extensionScope } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemTabIds,
  defineSystemTab,
  defineSystemTabSection,
} from "@checkstack/catalog-common";
import {
  AutomationApi,
  automationAccess,
  automationRoutes,
} from "@checkstack/automation-common";
import { automationsForSystemHref } from "@checkstack/automation-frontend";
import { automationsTabState, systemRunsQueryInput } from "./system-hub.logic";
import {
  automationRecordsSectionState,
  systemRecordsQueryInput,
} from "./automation-records.logic";

const ext = extensionScope({ pluginId: "catalog", idPrefix: "automation" });

/**
 * Every system hub contribution of the automation plugin: the Automations tab
 * (shown only when an automation ran for the system; not configurable, since
 * automations are not authored per system) and its "Automation records"
 * section (the open artifacts automations keep about the system; it also makes
 * the tab visible when no run of the window was about the system).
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
  // Section probe: the same query (and key) the section body issues.
  defineSystemTabSection({
    scope: ext,
    extensionId: "system-tab-section.automation-records",
    tabId: SystemTabIds.automations,
    order: 10,
    title: "Automation records",
    source: {
      api: AutomationApi,
      procedure: "listArtifacts",
      input: ({ systemId }) => systemRecordsQueryInput({ systemId }),
      state: ({ data }) => automationRecordsSectionState({ data }),
    },
    load: () =>
      import("./SystemAutomationRecordsSection").then((m) => ({
        default: m.SystemAutomationRecordsSection,
      })),
  }),
];
