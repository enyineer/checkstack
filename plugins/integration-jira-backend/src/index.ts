import { flattenAccessRules } from "@checkstack/common";
import {
  createBackendPlugin,
  coreServices,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  connectionStoreRef,
  integrationProviderExtensionPoint,
} from "@checkstack/integration-backend";
import {
  automationActionExtensionPoint,
  automationArtifactTypeExtensionPoint,
  automationTemplateExtensionPoint,
  automationTriggerConfigsRef,
  automationTriggerExtensionPoint,
  entityExtensionPoint,
} from "@checkstack/automation-backend";
import { pluginMetadata, jiraCapabilities, jiraAccess } from "@checkstack/integration-jira-common";
import { createJiraProvider } from "./provider";
import {
  createJiraActions,
  jiraIssueArtifactType,
  jiraIssueSearchArtifactType,
} from "./automations";
import * as schema from "./schema";
import { createJiraIssueTriggers } from "./lifecycle/triggers";
import { createIssueLifecycleStore } from "./lifecycle/store";
import { createIssueLifecycleJob } from "./lifecycle/setup";
import { jiraAutomationTemplates } from "./automation-templates";

export const jiraPlugin = createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Per-action access rules: a runAs service account must hold the matching
    // rule for the dispatch engine to run that Jira action. Registered so they
    // appear in the access catalog and can be granted to roles.
    env.registerAccessRules(flattenAccessRules(jiraAccess));
    env.registerCapabilities(Object.values(jiraCapabilities));

    env.registerInit({
      schema,
      deps: {
        logger: coreServices.logger,
        advisoryLock: coreServices.advisoryLock,
      },
      afterPluginsReady: async ({
        database,
        advisoryLock,
        emitHook,
      }) => {
        // Started here (not in init) because the poller emits through
        // `emitHook`, which only exists once all plugins are ready.
        env.registerJob(
          createIssueLifecycleJob({
            advisoryLock,
            emitHook,
            store: createIssueLifecycleStore(
              database as SafeDatabase<typeof schema>,
            ),
            getTriggerConfigs: () =>
              env.getService(automationTriggerConfigsRef),
            getConnectionStore: () => env.getService(connectionStoreRef),
          }),
        );
      },
      init: async ({ logger }) => {
        // Register the jira.issue artifact type early so downstream
        // plugins / the editor can see it. Safe in `register()` since the
        // extension point is buffered.
        const artifactTypes = env.getExtensionPoint(
          automationArtifactTypeExtensionPoint,
        );
        artifactTypes.register(jiraIssueArtifactType);
        artifactTypes.register(
          jiraIssueSearchArtifactType,
        );

        // Issue-lifecycle triggers (created / updated / started matching /
        // stopped matching / status changed). All back onto one hook the poller
        // emits; registered here so the editor catalog sees them early.
        const automationTriggers = env.getExtensionPoint(
          automationTriggerExtensionPoint,
        );
        for (const trigger of createJiraIssueTriggers()) {
          automationTriggers.register(trigger);
        }

        // Ready-made Jira automations for the editor's template gallery (each
        // skipped at boot when a plugin it names, e.g. incident, is absent).
        const automationTemplates = env.getExtensionPoint(
          automationTemplateExtensionPoint,
        );
        for (const template of jiraAutomationTemplates) {
          automationTemplates.register(template);
        }

        // The poller's tables are a diff baseline / cursor for an EXTERNAL
        // system (Jira is the source of truth), not reactive Checkstack state.
        const entityPoint = env.getExtensionPoint(entityExtensionPoint);
        entityPoint.declareNonReactiveState({
          table: "jira_issue_snapshots",
          reason: "externally-owned",
          note: "Last observed state of watched Jira issues; the diff baseline for the issue-lifecycle triggers. Jira owns the real state.",
        });
        entityPoint.declareNonReactiveState({
          table: "jira_poll_cursors",
          reason: "bookkeeping",
          note: "Per-watch poll cursor of the Jira issue-lifecycle poller.",
        });

        logger.debug("🔌 Registering Jira Integration Provider...");

        // Integration provider: connection test and option resolvers for
        // the automation actions registered below.
        const jiraProvider = createJiraProvider();
        const integrationExt = env.getExtensionPoint(
          integrationProviderExtensionPoint,
        );
        integrationExt.register(jiraProvider);

        // Actions fetch the connection store lazily inside `execute`
        // via `getService(connectionStoreRef)`. Doing it at execute
        // time (rather than baking it in as an init-time closure
        // dependency) lets this plugin's init run without consuming
        // `connectionStoreRef` — important because integration-backend
        // registers that service inside its own `init()`, so the
        // topological sort can't statically order this plugin's init
        // after that.
        const automationActions = env.getExtensionPoint(
          automationActionExtensionPoint,
        );
        for (const action of createJiraActions()) {
          automationActions.register(action);
        }

        logger.info("✅ Jira Integration Plugin registered");
      },
    });
  },
});

export default jiraPlugin;
