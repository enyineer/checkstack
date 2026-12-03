/**
 * Runtime wiring of the issue-lifecycle poller: one recurring queue job, the
 * watch-set derivation from enabled automations, and connection loading.
 */
import type {
  AdvisoryLockService,
  EmitHookFn,
  Logger,
} from "@checkstack/backend-api";
import type { QueueManager } from "@checkstack/queue-api";
import type { AutomationTriggerConfigReader } from "@checkstack/automation-backend";
import type { ConnectionStore } from "@checkstack/integration-backend";
import { createJiraClientFromConfig } from "../jira-client";
import type { JiraConnectionConfig } from "../provider";
import { extractWatchKey } from "./issue-filter";
import { runPollTick } from "./poller";
import type { IssueLifecycleStore, WatchKey } from "./store";
import { issueChangedHook, JIRA_ISSUE_TRIGGER_EVENT_IDS } from "./triggers";

export const ISSUE_POLL_QUEUE = "integration-jira-issue-poll";
const ISSUE_POLL_JOB_ID = "integration-jira-issue-poll-tick";
const ISSUE_POLL_CONSUMER_GROUP = "integration-jira-issue-poll-worker";
/** Poll cadence - the worst-case latency of a Jira issue trigger. */
export const ISSUE_POLL_INTERVAL_SECONDS = 60;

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

export async function setupIssueLifecyclePolling({
  queueManager,
  store,
  advisoryLock,
  emitHook,
  logger,
  getTriggerConfigs,
  getConnectionStore,
}: {
  queueManager: QueueManager;
  store: IssueLifecycleStore;
  advisoryLock: AdvisoryLockService;
  emitHook: EmitHookFn;
  logger: Logger;
  /** Resolved lazily per tick (service registered by automation-backend). */
  getTriggerConfigs: () => Promise<AutomationTriggerConfigReader>;
  /** Resolved lazily per tick (service registered by integration-backend). */
  getConnectionStore: () => Promise<ConnectionStore>;
}): Promise<void> {
  const queue = queueManager.getQueue<{ tick: true }>(ISSUE_POLL_QUEUE);

  await queue.consume(
    async () => {
      const triggerConfigs = await getTriggerConfigs();
      const connectionStore = await getConnectionStore();
      await runPollTick({
        listWatches: () => listWatches({ triggerConfigs }),
        loadClient: async (connectionId) => {
          const connection =
            await connectionStore.getConnectionWithCredentials(connectionId);
          if (!connection) {
            return { error: `Jira connection not found: ${connectionId}` };
          }
          const config = connection.config as JiraConnectionConfig;
          return {
            client: createJiraClientFromConfig(config, logger),
            baseUrl: config.baseUrl,
          };
        },
        store,
        tryLock: (key) => advisoryLock.tryAcquire(key),
        emit: (payload) => emitHook(issueChangedHook, payload),
        logger,
      });
    },
    {
      consumerGroup: ISSUE_POLL_CONSUMER_GROUP,
      // A failed tick is simply retried by the next one (the cursor only
      // advances on success), so a queue-level retry would only duplicate.
      maxRetries: 0,
    },
  );

  await queue.scheduleRecurring(
    { tick: true },
    { jobId: ISSUE_POLL_JOB_ID, intervalSeconds: ISSUE_POLL_INTERVAL_SECONDS },
  );
  logger.debug(
    `Jira issue lifecycle polling scheduled every ${ISSUE_POLL_INTERVAL_SECONDS}s`,
  );
}
