import { CHECKSTACK_NAMESPACE } from "@checkstack/gitops-common";
import { automationHooks } from "@checkstack/automation-backend-api";
import { gitopsHooks } from "@checkstack/gitops-backend-api";
import { statusPageHooks } from "@checkstack/status-page-backend-api";
import { defineSystemHubChangeHook } from "@checkstack/catalog-backend-api";
import {
  GITOPS_SYSTEM_KIND,
  PLATFORM_SOURCE_IDS,
  PLATFORM_SOURCE_LABELS,
} from "./platform-sources";
import type { RegisteredSystemHubContributor } from "./registry";

/**
 * Change feeds of the PLATFORM sources the hub reads itself (status pages,
 * automation runs, GitOps syncs). These platforms define their own hooks and
 * know nothing about systems or the hub (platform never imports domain), so
 * catalog adapts them here into the same shape a domain contributor declares.
 * `subscribeSystemHubChangeHooks` then re-emits
 * `catalog.system.situation_changed` for the systems each event names.
 */
export function createPlatformChangeContributors(): RegisteredSystemHubContributor[] {
  return [
    {
      pluginId: "status-page",
      contributor: {
        id: PLATFORM_SOURCE_IDS.statusPages,
        label: PLATFORM_SOURCE_LABELS.statusPages,
        feedsReach: true,
        access: { kind: "delegated" },
        changeHooks: [
          defineSystemHubChangeHook({
            hook: statusPageHooks.systemReferencesChanged,
            systemIds: (payload) => payload.systemIds,
          }),
        ],
      },
    },
    {
      pluginId: "automation",
      contributor: {
        id: PLATFORM_SOURCE_IDS.automations,
        label: PLATFORM_SOURCE_LABELS.automations,
        feedsReach: false,
        access: { kind: "delegated" },
        changeHooks: [
          defineSystemHubChangeHook({
            hook: automationHooks.runChanged,
            // A run started by an incident names its systems, its context key is
            // the incident. Deliveries queued before 1.0 have the key alone.
            systemIds: ({ systemIds, contextKey }) =>
              systemIds && systemIds.length > 0 ? systemIds : contextKey ? [contextKey] : [],
          }),
        ],
      },
    },
    {
      pluginId: "gitops",
      contributor: {
        id: PLATFORM_SOURCE_IDS.gitops,
        label: PLATFORM_SOURCE_LABELS.gitops,
        feedsReach: false,
        access: { kind: "delegated" },
        changeHooks: [
          defineSystemHubChangeHook({
            hook: gitopsHooks.syncEventRecorded,
            // Only the System kind has a hub; other kinds change nothing here.
            systemIds: (payload) =>
              payload.kind === GITOPS_SYSTEM_KIND &&
              (payload.namespace ?? CHECKSTACK_NAMESPACE) === CHECKSTACK_NAMESPACE
                ? [payload.entityId]
                : [],
          }),
        ],
      },
    },
  ];
}
