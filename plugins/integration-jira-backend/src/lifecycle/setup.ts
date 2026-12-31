/**
 * Runtime wiring of the issue-lifecycle poller: the poll job, the watch-set
 * derivation from enabled automations, and connection loading.
 */
import { noLongerExistsText } from "@checkstack/common";
import type {
  AdvisoryLockService,
  EmitHookFn,
  JobDefinition,
} from "@checkstack/backend-api";
import type { AutomationTriggerConfigReader } from "@checkstack/automation-backend-api";
import type { ConnectionStore } from "@checkstack/integration-backend-api";
import { createJiraClientFromConfig } from "../jira-client";
import { jiraProvider } from "../provider";
import { issuePollJob } from "./jobs";
import { extractWatchKey } from "./issue-filter";
import { runPollTick } from "./poller";
import type { IssueLifecycleStore, WatchKey } from "./store";
import { issueChangedHook, JIRA_ISSUE_TRIGGER_EVENT_IDS } from "./triggers";

/** Distinct (connection, project) pairs referenced by enabled Jira triggers. */
export async function listWatches({
  triggerConfigs,
}: {
  triggerConfigs: AutomationTriggerConfigReader;
}): Promise<WatchKey[]> {
  const configs = await triggerConfigs.listEnabledTriggerConfigs({
    eventIds: JIRA_ISSUE_TRIGGER_EVENT_IDS,
  });
  const byKey = new Map<string, WatchKey>();
  for (const { config } of configs) {
    const watch = extractWatchKey(config);
    if (watch) byKey.set(`${watch.connectionId}\u0000${watch.projectKey}`, watch);
  }
  return [...byKey.values()];
}

/** The issue-lifecycle poll job: register it with `env.registerJob`. */
export function createIssueLifecycleJob({
  store,
  advisoryLock,
  emitHook,
  getTriggerConfigs,
  getConnectionStore,
}: {
  store: IssueLifecycleStore;
  advisoryLock: AdvisoryLockService;
  emitHook: EmitHookFn;
  /** Resolved lazily per tick (service registered by automation-backend). */
  getTriggerConfigs: () => Promise<AutomationTriggerConfigReader>;
  /** Resolved lazily per tick (service registered by integration-backend). */
  getConnectionStore: () => Promise<ConnectionStore>;
}): JobDefinition {
  return {
    ...issuePollJob,
    run: async ({ logger }) => {
      const triggerConfigs = await getTriggerConfigs();
      const connectionStore = await getConnectionStore();
      await runPollTick({
        listWatches: () => listWatches({ triggerConfigs }),
        loadClient: async (connectionId) => {
          const connection = await connectionStore.getConnectionForProvider({
            provider: jiraProvider,
            connectionId,
          });
          if (!connection) {
            return { error: noLongerExistsText({ thing: "Jira connection" }) };
          }
          const { config } = connection;
          return {
            client: createJiraClientFromConfig(config, logger),
            baseUrl: config.baseUrl,
          };
        },
        store,
        tryLock: (key) => advisoryLock.tryAcquire(key),
        emit: (payload, options) =>
          emitHook({ hook: issueChangedHook, payload, occurredAt: options?.occurredAt }),
        logger,
      });
    },
  };
}
