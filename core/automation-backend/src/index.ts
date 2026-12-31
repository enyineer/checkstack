import {
  createQueueDrainRequester,
  createQueueDrainWorker,
  withQueuedRunCleanup,
} from "./dispatch/run-queue";
import { notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";
import { hostServices } from "@checkstack/backend-api/host";
import { createTriggerConfigReader } from "./trigger-config-reader";
import { problemAutomationTemplates } from "./problem-templates";
import { upgradeNoticeExtensionPoint } from "@checkstack/updates-backend-api";
import { automationUpgradeNotices } from "./upgrade-notices";
import {
  secretReferenceExtensionPoint,
} from "@checkstack/secrets-backend-api";
import { createAutomationSecretReferenceContributor } from "./secret-usage-contributor";
import { createActionConfigValidator } from "./config-registry-validator";
import { createAutomationConnectionUsage } from "./connection-usage";
import { createAutomationApplicationUsage } from "./application-usage";
import { applicationUsageExtensionPoint } from "@checkstack/auth-backend-api";
import { OUTWARD_STALE_AFTER_SECONDS, configRegistryValidatorExtensionPoint, createBackendPlugin, coreHooks, coreServices, runOnce, runUpgradeStep, type EmitHookFn, type SafeDatabase, type WorkerHandle, containsPattern, namesToResources } from "@checkstack/backend-api";
import { createAutomationNotificationAccessResolver } from "./notification-access";
import {
  automationResource,
  automationResourceTypes,
  automationCapabilities,
  automationContract,
  automationRoutes,
  pluginMetadata,
  runRetentionSettings,
} from "@checkstack/automation-common";
import {
  EMPTY_READ_SCOPE,
  extractErrorMessage,
  resolveRoute,
} from "@checkstack/common";
import { eq, inArray, ilike } from "drizzle-orm";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import {
  createDefaultFilterRegistry,
} from "@checkstack/template-engine";
import { automationHealthStateExtensionPoint } from "@checkstack/automation-backend-api/host";
import { AutomationHealthStateRegistry } from "./health-state-provider";
import { AuthApi } from "@checkstack/auth-common";
import { grantPendingRules } from "./migration/pending-rule-grants";
import { NotificationApi, alertTypeToRecord, targetToRegistration } from "@checkstack/notification-common";
import { problemGateReaderRef, problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import {
  automationAccess as automationRules,
  automationProblem,
  automationDefinitionBrokenProblem,
  automationProblemsAlertType,
  automationRunFailingProblem,
  automationTarget,
} from "@checkstack/automation-common";
import {
  buildAutomationProblemDispatch,
  buildRunFailingDispatch,
  createCloseProblemAction,
  createOpenProblemAction,
  createRunFailingReporter,
  problemArtifactType,
} from "./problems";
import { loadRunFailureContext } from "./run-failure-context";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend-api";
import {
  aiToolExtensionPoint,
  aiGuidanceExtensionPoint,
  aiScriptContextExtensionPoint,
} from "@checkstack/ai-backend-api";
import { AUTOMATION_SCRIPT_CONTEXTS } from "./ai/automation-script-tools";
import {
  buildAutomationAiTools,
  buildAutomationGuidance,
} from "./ai/register-ai-tools";
import {
  createSystemAccessResolver,
  createTriageChangeNotifier,
  triageIssueSourceExtensionPoint,
  triageTaskSourceExtensionPoint,
} from "@checkstack/triage-backend-api";
import {
  createAutomationRunReader,
  createAutomationTaskSource,
  createAutomationTriageSource,
} from "./triage-source";
import { registerAutomationGitOpsKind } from "./gitops-kinds";
import {
  createAutomationWrites,
  type AutomationWrites,
} from "./automation-writes";
import { registerAutomationGitOpsDocumentation } from "./gitops-docs";

import { createTriggerRegistry } from "./trigger-registry";
import { createPluginFilterRegistry } from "./plugin-filter-registry";
import { createActionRegistry } from "./action-registry";
import { createArtifactTypeRegistry } from "./artifact-type-registry";
import { createArtifactStore } from "./artifact-store";
import {
  reconcileLifecycleArtifacts,
  subscribeArtifactLifecycle,
} from "./artifact-lifecycle";
import { resolveArtifactReadScope } from "./dispatch/find-artifact";
import { createAutomationStore } from "./automation-store";
import { reportDefinitionAttention } from "./definition-attention";
import { collectDefinitionIssues } from "./validate-definition";
import {
  scheduleActionConfigSecretBackfill,
  createActionConfigSecrets,
  withActionConfigSecrets,
} from "./action-config-secret-store";
import { createAutomationRouter } from "./router";
import { runWebhookSubscriptionMigration } from "./migration/from-webhook-subscriptions";
import { createWebhookSubscriptionStep } from "./migration/webhook-subscription-step";
import { runDefinitionUpgradeMigration } from "./migration/definition-upgrades";
import {
  createDelayQueueWorker,
  createStepRetryQueueWorker,
} from "./dispatch/delay-queue";
import { createDwellQueueWorker } from "./dispatch/dwell-queue";
import { createWaitTimeoutQueueWorker } from "./dispatch/wait-timeout-queue";
import { createDispatchQueueWorker } from "./dispatch/stage2-dispatch";
import {
  startStage1Router,
  type Stage1Router,
} from "./dispatch/stage1-router";
import { createDwellStore } from "./dispatch/dwell-store";
import { createRunAsAccessResolver } from "./dispatch/run-as";
import { createWindowStore } from "./dispatch/window-store";
import { createRunStore } from "./dispatch/run-state";
import { automationHooks } from "@checkstack/automation-backend-api";
import { createRunStateStore } from "./dispatch/run-state-store";
import { createRunSecretRegistry } from "./dispatch/run-secret-registry";
import {
  connectionStoreRef,
  connectionUsageExtensionPoint,
} from "@checkstack/integration-backend-api";
import {
  startStalledSweeper,
  type StalledSweeper,
} from "./dispatch/stalled-sweeper";
import {
  deriveTriggerId,
  fireForAutomation,
  setupTriggerSubscriptions,
  type TriggerSubscriptions,
} from "./dispatch/trigger-subscriber";
import type { DispatchDeps } from "./dispatch/types";
import { assembleDispatchGetService } from "./dispatch/assemble-get-service";
import { automationActionExtensionPoint, automationTriggerConfigsRef, automationArtifactTypeExtensionPoint, automationFilterExtensionPoint, automationTemplateExtensionPoint, automationTriggerExtensionPoint, automationOutcomeExtensionPoint, automationTargetProviderExtensionPoint } from "@checkstack/automation-backend-api";
import {
  createAutomationTemplateRegistry,
} from "./template-registry";
import { createOutcomeRegistry } from "./outcomes/outcome-registry";
import { createTargetProviderRegistry } from "./outcomes/target-registry";
import { createCallerTargetReader } from "./outcomes/target-reader";
import { compileOutcomes } from "./outcomes/outcome-compiler";
import { withOutcomeLatchCleanup } from "./outcomes/latch-cleanup";
import {
  createMembershipChangeEmitter,
  handleTargetMembershipChanged,
  TARGET_MEMBERSHIP_CHANGED_HOOK,
  TARGET_MEMBERSHIP_WORKER_GROUP,
} from "./outcomes/membership";
import { createLatchStore } from "./dispatch/latch-store";
import { validateTemplates } from "./validate-templates";
import { createIntegrationConnectionDirectory } from "./template-connection-directory";
import {
  createTimeTriggerScheduler,
  nameTimeSchedules,
  registerBuiltinTriggers,
  runTimeTriggerTick,
  BuiltinTriggerTickPayloadSchema,
  type BuiltinTriggerTickPayload,
} from "./builtin-triggers";
import {
  builtinTriggerWorker,
  runRetentionJob,
  timeTriggerSchedulesJob,
} from "./jobs";
import { runRunRetention } from "./retention";
import {
  createChangeDeriverRegistry,
  createChangeEmitter,
  createEntityChangedSubscriptions,
  createEntityRegistry,
  createEntityStore,
  entityExtensionPoint,
} from "./entity";
import { ENTITY_CHANGED_HOOK } from "./entity/hook";
import { toTriggerDefinition } from "@checkstack/automation-backend-api";
import { entityChangeRegistration } from "./entity/entity-change-registration";
import {
  notifyUserAction,
  logAction,
  notifyUserArtifactType,
} from "./builtin-actions";
import { aiAnalyzeAction, aiAnalysisArtifactType } from "./ai-action";
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";
import { automationRunsCounter } from "./usage-counter";
import * as schema from "./schema";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { automationTourContribution } from "@checkstack/automation-common";

/**
 * Internal env stash used to thread registries / stores from `register()`
 * and `init()` into `afterPluginsReady()`. Mirrors the established
 * pattern in `integration-backend/src/index.ts`.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    const triggerRegistry = createTriggerRegistry();
    const actionRegistry = createActionRegistry();
    const artifactTypeRegistry = createArtifactTypeRegistry();
    // Curated example-automation templates contributed by core + plugins.
    // Validated against the live registries in `afterPluginsReady` before
    // any are served (see `validate-templates.ts`).
    const templateRegistry = createAutomationTemplateRegistry();
    // Outcomes (purpose-specific triggers / conditions over a target) and the
    // target-dimension providers they resolve through. Outcomes are validated
    // against the registered entity kinds in `afterPluginsReady`.
    const outcomeRegistry = createOutcomeRegistry();
    const targetProviderRegistry = createTargetProviderRegistry();
    // Target membership changes reported by the target providers; buffered
    // until `emitHook` is wired in `afterPluginsReady`.
    const membershipChanges = createMembershipChangeEmitter();
    // Shared filter registry — seeded with the built-in defaults (incl.
    // the Wave-2 duration helpers) and extended by plugins via the
    // filter extension point in Phase 1. The dispatch engine reads from
    // this same instance, so plugin filters are live by `init()`.
    const filterRegistry = createPluginFilterRegistry({
      builtins: createDefaultFilterRegistry(),
    });

    // Run-scoped secret registry — created here in `register()` (it has no
    // deps) so the SAME instance backs both the dispatch masking choke
    // points (wired in `init()`) and the entity-store masking choke point
    // (run-originated entity writes mask through this in the handle).
    const secretRegistry = createRunSecretRegistry();

    // Entity state machine (reactive automation engine §4). The change
    // emitter buffers until `emitHook` is wired in `afterPluginsReady`
    // (§3.7); the registry exposes `defineEntity` / `declareNonReactiveState`
    // through the extension point below, callable from other plugins'
    // `register`/`init`. The DB-backed store is bound in `init()` (after
    // migrations run).
    const entityChangeEmitter = createChangeEmitter();
    const entityRegistry = createEntityRegistry({
      secretRegistry,
      emitter: entityChangeEmitter,
    });

    // Reactive dispatch pipeline (reactive automation engine §7). The
    // change-deriver registry maps a kind's change → trigger event id(s)
    // for Stage-1 routing; per-domain derivers are registered in Phase 4.
    // The entity-changed subscription service rides ENTITY_CHANGED (filtered
    // by kind) so other plugins can react without touching the internal hook
    // (§6.1). Both buffer registrations made before afterPluginsReady wires
    // the real `onHook`.
    const changeDerivers = createChangeDeriverRegistry();
    const entityChangedSubscriptions = createEntityChangedSubscriptions();
    // Wired in afterPluginsReady (the real `emitHook` is only injectable there).
    const triageRunNotifier = createTriageChangeNotifier();
    // The real `emitHook` is only injectable in `afterPluginsReady`; no
    // automation write can happen before it is wired.
    const emitHookHolder: { current?: EmitHookFn } = {};
    let emitRunChanged:
      | ((payload: {
          runId: string;
          contextKey: string | null;
          systemIds: string[];
        }) => Promise<void>)
      | undefined;

    // Bridge holders for values created in init() and consumed by
    // afterPluginsReady()/registerCleanup() (all closures nested in this
    // register() scope). Pod-local setup handles, never queryable current
    // state, so they are scale-safe (mirrors healthcheck-backend's
    // `storedEmitHook`). The registries above are already register-scope consts
    // and are referenced directly.
    let triggerSubscriptions: TriggerSubscriptions | undefined;
    let stalledSweeper: StalledSweeper | undefined;
    let stage1Router: Stage1Router | undefined;
    let membershipSubscription: (() => Promise<void>) | undefined;

    const automationRegistration = env.registerResource({ resource: automationResource });
    env.registerCapabilities(Object.values(automationCapabilities));

    // Phase 1: register the entity extension point so other plugins can
    // resolve it and call `defineEntity` during their own register/init.
    env.registerExtensionPoint({
      ref: entityExtensionPoint,
      create: ({ plugin }) => {
      // Kinds, non-reactive declarations and subscriptions are bound to the
      // contributing plugin so they leave with it on uninstall.
      const ownedEntities = entityRegistry.forPlugin({ owner: plugin });
      const ownedSubscriptions = entityChangedSubscriptions.forPlugin({
        owner: plugin,
      });
      return {
      defineEntity: (input) => {
        const triggers = input.triggers ?? [];
        // Validates that every trigger is defined for THIS entity kind.
        const registration = entityChangeRegistration({
          pluginId: plugin.pluginId,
          entity: input,
          triggers,
          toPayload: input.toPayload,
        });
        const handle = ownedEntities.defineEntity(input);
        // The entity's triggers register under the owning plugin's id and
        // Stage-1 routing derives the fired ids from them: one declaration,
        // no hand-kept deriver or `trigger.event` constant. Each trigger
        // builds (and validates) its own payload.
        for (const trigger of triggers) {
          triggerRegistry.register(toTriggerDefinition(trigger), plugin);
        }
        changeDerivers.register(registration);
        return handle;
      },
      declareNonReactiveState: ownedEntities.declareNonReactiveState,
      onEntityChanged: ownedSubscriptions.onEntityChanged,
      };
    },
    });

    env.registerExtensionPoint({
      ref: automationTriggerExtensionPoint,
      create: ({ plugin }) => ({
      register: (definition) => {
        triggerRegistry.register(definition, plugin);
      },
    }),
    });

    env.registerExtensionPoint({
      ref: automationActionExtensionPoint,
      create: ({ plugin }) => ({
      register: (definition) => {
        actionRegistry.register(definition, plugin);
      },
    }),
    });

    env.registerExtensionPoint({
      ref: automationArtifactTypeExtensionPoint,
      create: ({ plugin }) => ({
        register: (definition) => {
          artifactTypeRegistry.register(definition, plugin);
        },
      }),
    }
    );

    env.registerExtensionPoint({
      ref: automationTemplateExtensionPoint,
      create: ({ plugin }) => ({
      register: (template) => {
        templateRegistry.register(template, plugin);
      },
    }),
    });

    env.registerExtensionPoint({
      ref: automationOutcomeExtensionPoint,
      create: ({ plugin }) => ({
      register: (spec) => {
        outcomeRegistry.register(spec, plugin);
      },
    }),
    });

    env.registerExtensionPoint({
      ref: automationTargetProviderExtensionPoint,
      create: ({ plugin }) => ({
        register: (provider) => {
          targetProviderRegistry.register(provider, plugin);
        },
        membershipChanged: (change) => membershipChanges.notify(change),
      }),
    }
    );

    // automation-backend ships no templates of its own: each template is
    // contributed by the plugin that owns its capability (see the templates
    // developer guide), so the platform never names a domain plugin's ids.

    // Plugin-contributed filters. `filterRegistry` is the engine's registry
    // plus an owner-tracking `automation.filter` registry: a duplicate or a
    // built-in name throws at registration, and an uninstalled plugin's
    // filters stop resolving. It is the same instance the dispatch deps use,
    // so contributions are live as soon as they register.
    env.registerExtensionPoint({
      ref: automationFilterExtensionPoint,
      create: ({ plugin }) => ({
      register: (definition) => {
        filterRegistry.contribute({ owner: plugin, definition });
      },
    }),
    });

    // Live health state for the sensing layer is CONTRIBUTED by the plugin that
    // owns health checks (automation imports no health-check package). Buffered
    // here; `current()` is undefined on installs without one (fail-open).
    const healthStateRegistry = new AutomationHealthStateRegistry();
    env.registerExtensionPoint({
      ref: automationHealthStateExtensionPoint,
      create: ({ plugin }) => healthStateRegistry.forPlugin({ owner: plugin }),
    }
    );

    env.registerInit({
      clients: { auth: AuthApi, notification: NotificationApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        rpcClientAs: hostServices.rpcClientAs,
        rpcClientAsUser: hostServices.rpcClientAsUser,
        queueManager: coreServices.queueManager,
        signalService: coreServices.signalService,
        advisoryLock: coreServices.advisoryLock,
        settings: coreServices.settings,
        problemGates: problemGateReaderRef,
      },
      init: async ({ clients,
        logger,
        database,
        rpc,
        rpcClient,
        rpcClientAs,
        rpcClientAsUser,
        queueManager,
        signalService,
        advisoryLock,
        settings,
        problemGates,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(automationTourContribution);
        // Opt-in anonymous usage reporting (see usage-reporting-backend).
        automationRunsCounter.current = env
          .getExtensionPoint(usageMetricsExtensionPoint)
          .register({
            kind: "counter",
            id: "runs_started",
            label: "Automation runs started",
            description: "How many automation runs started (a count, no content).",
            unit: "runs",
          });

        const typedDb = database as SafeDatabase<typeof schema>;

        // ─── Problems: "Automation failing" and "Automation problem" ───────
        // A failed run opens "Automation failing", the next successful run
        // closes it (reported from the run store's terminal-status choke
        // point below). "Open problem" / "Close problem" steps report the
        // automation's own problems. Managers of automations hear about a
        // failing automation without a follow.
        const loadAutomationName = async (automationId: string) => {
          const [row] = await typedDb
            .select({ name: schema.automations.name })
            .from(schema.automations)
            .where(eq(schema.automations.id, automationId))
            .limit(1);
          return row?.name ?? null;
        };
        // Automations are team-scoped: a person hears about an automation's
        // problems when they can read it (global rule or a grant), a team
        // channel when the team holds a grant on it.
        env.getExtensionPoint(notificationResourceAccessExtensionPoint).register(
          createAutomationNotificationAccessResolver({ authClient: clients.auth }),
        );
        const problemsPoint = env.getExtensionPoint(problemKindExtensionPoint);
        const runFailingProblems = problemsPoint.register({ kind: automationRunFailingProblem,
          notify: async (context) => {
            const managerUserIds = await clients.auth.listUsersWithAccessRule({
              accessRule: automationRules.manage.qualifiedId,
            });
            await clients.notification.notifyFollowers(
              buildRunFailingDispatch({ context, managerUserIds }),
            );
          },
        });
        // Stored automations that refer to something that no longer exists:
        // no notification (the admin finds it in the problems list and on the
        // automation itself), only the shared problem state.
        const definitionProblems = problemsPoint.register({
          kind: automationDefinitionBrokenProblem,
        });
        const automationProblems = problemsPoint.register({ kind: automationProblem,
          notify: async (context) => {
            await clients.notification.notifyFollowers(
              buildAutomationProblemDispatch({ context }),
            );
          },
        });
        const reportRunOutcome = createRunFailingReporter({
          handle: runFailingProblems,
          loadAutomationName,
          loadFailureContext: ({ automationId, runId }) =>
            loadRunFailureContext({
              db: typedDb,
              automationId,
              runId,
              actionLabelOf: (qualifiedActionId) =>
                actionRegistry.getAction(qualifiedActionId)?.label,
            }),
        });
        // A deleted automation takes its problems with it.
        const deleteProblemsOf = async (automationId: string) => {
          await runFailingProblems.deleteForSubject({ automationId });
          await automationProblems.deleteForSubject({ automationId });
          await definitionProblems.deleteForSubject({ automationId });
        };

        // Action-config `secret()` fields: extracted into the internal secret
        // store on every write, redacted on every API read, resolved per step.
        const actionConfigSecrets = createActionConfigSecrets({
          getActionSchema: (id) => actionRegistry.getAction(id)?.config.schema,
          getInternalSecrets: async () => {
            const secrets = await env.getService(coreServices.secrets);
            return secrets.internal;
          },
          advisoryLock,
        });

        // GitOps `Automation` kind. It writes through the SAME write path as
        // the router (`writesHolder.current`, set below once the decorated
        // store exists); the accessor is only called at sync time, after init.
        const writesHolder: { current?: AutomationWrites } = {};
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
        registerAutomationGitOpsKind({
          kindRegistry,
          secrets: actionConfigSecrets,
          getWrites: () => {
            if (!writesHolder.current) {
              throw new Error("Automation write path is not initialized yet");
            }
            return writesHolder.current;
          },
        });

        // Register the GitOps spec-schema documentation PROVIDER for the
        // `Automation` kind HERE in register() (not afterPluginsReady). It is a
        // LAZY provider: it re-reads the trigger/action registries on every
        // kind-browser query (`describeKinds()`), so it needs no populated
        // registries at registration time — registering it early, before any
        // init / afterPluginsReady ordering, guarantees it is always present.
        // Surfaces each trigger's / provider action's config schema in the Kind
        // Registry, conditioned on the chosen `triggers[].event` /
        // `actions[].action`.
        registerAutomationGitOpsDocumentation({
          kindRegistry,
          triggerRegistry,
          actionRegistry,
        });

        logger.debug("⚙️  Initializing Automation Backend...");

        // Report `${{ secrets.NAME }}` references to the secrets platform.
        env.getExtensionPoint(secretReferenceExtensionPoint).register(
          createAutomationSecretReferenceContributor({ db: typedDb }),
        );
        // Say which automations use a connection before one is deleted.
        env.getExtensionPoint(connectionUsageExtensionPoint).register(
          createAutomationConnectionUsage({ db: typedDb }),
        );
        // And which run as an API application.
        env.getExtensionPoint(applicationUsageExtensionPoint).register(
          createAutomationApplicationUsage({ db: typedDb }),
        );

        // Resolve/search automations by name for the Teams admin UI (team
        // grants are stored as opaque automation.automation:<id> rows). Lets
        // the auth backend render grants by name and power the grant picker
        // without depending on automation.
        automationRegistration.provide({
          resolver: {
          resolve: async ({ ids }) => {
            if (ids.length === 0) return namesToResources({ names: new Map() });
            const rows = await typedDb
              .select({
                id: schema.automations.id,
                name: schema.automations.name,
              })
              .from(schema.automations)
              .where(inArray(schema.automations.id, ids));
            return namesToResources({ names: new Map(rows.map((r) => [r.id, r.name])) });
          },
          search: async ({ query, limit }) => {
            const rows = await typedDb
              .select({
                id: schema.automations.id,
                name: schema.automations.name,
              })
              .from(schema.automations)
              .where(ilike(schema.automations.name, containsPattern(query)))
              .limit(limit);
            return { items: rows };
          },
          },
        });

        // Run-scoped secret registry: created in `register()` (the SAME
        // instance) so it accumulates every secret value resolved during a
        // run and every persistence choke point (run store step/run output,
        // run-state scope snapshot, artifact data, AND run-originated entity
        // writes) masks before write.
        const artifactStore = createArtifactStore(database, secretRegistry);
        const requestQueueDrain = createQueueDrainRequester({
          queueManager,
          runStore: () => runStore,
          logger,
        });
        const runStore = createRunStore(
          database,
          logger,
          secretRegistry,
          ({ runId, automationId, contextKey, systemIds, status, errorMessage, triggerEventId }) => {
            // A run that ended may have runs waiting behind it (`queued` mode).
            const ended = status !== "pending" && status !== "running" && status !== "waiting";
            if (ended) void requestQueueDrain({ automationId });
            // A finished run opens or closes its automation's "Automation
            // failing" problem (best-effort: never fails the run).
            if (status === "success" || status === "failed") {
              void reportRunOutcome({
                runId,
                automationId,
                status,
                errorMessage: errorMessage ?? null,
                triggerEventId: triggerEventId ?? null,
              }).catch((error: unknown) => {
                logger.warn(`automation failing problem report failed: ${String(error)}`);
              });
            }
            // A finished run may add or clear an automation issue on Home.
            if (ended) {
              triageRunNotifier.notify(systemIds.length > 0 ? { systemIds } : {});
            }
            // Refreshes the recent runs of every system the run is about. Bound
            // in afterPluginsReady; runs before that are not announced.
            if (contextKey === null && systemIds.length === 0) return;
            void emitRunChanged?.({ runId, contextKey, systemIds })?.catch((error) => {
              logger.warn(`automation run.changed hook failed: ${String(error)}`);
            });
          },
        );
        const runStateStore = createRunStateStore(
          database,
          secretRegistry,
        );
        const dwellStore = createDwellStore(database);
        const windowStore = createWindowStore(database);
        // Outcome-trigger latches (behavior first / all). The store decorator
        // drops them when an automation's trigger changes or it is disabled.
        const latchStore = createLatchStore(database);
        const latchCleanedStore = withOutcomeLatchCleanup({
          store: withQueuedRunCleanup({
            store: withActionConfigSecrets({
              store: createAutomationStore(database, logger),
              secrets: actionConfigSecrets,
            }),
            runStore,
          }),
          latchStore,
          logger,
        });
        const automationStore: typeof latchCleanedStore = {
          ...latchCleanedStore,
          delete: async (id, options) => {
            await latchCleanedStore.delete(id, options);
            await deleteProblemsOf(id);
          },
        };
        // The ONE automation write path: the router and the GitOps kind both
        // write through it, so validation and side effects cannot diverge.
        const baseWrites = createAutomationWrites({
          automationStore,
          registries: {
            triggerRegistry,
            actionRegistry,
            artifactTypes: artifactTypeRegistry,
            outcomes: { outcomes: outcomeRegistry, targets: targetProviderRegistry },
          },
          authClient: clients.auth,
          emitHook: async (args) => {
            await emitHookHolder.current?.(args);
          },
        });
        // Every save re-checks the saved definition for the "needs attention"
        // problem, so a fix (or a new break) shows without waiting for a boot.
        // Fail-open: the write has committed, the check is only information.
        const definitionCheck = (definition: unknown) =>
          collectDefinitionIssues(definition, {
            stored: true,
            triggerRegistry,
            actionRegistry,
            artifactTypes: artifactTypeRegistry,
            outcomes: { outcomes: outcomeRegistry, targets: targetProviderRegistry },
          });
        const recheckDefinition = async (automationId: string) => {
          try {
            const [row] = await typedDb
              .select({
                id: schema.automations.id,
                name: schema.automations.name,
                definition: schema.automations.definition,
              })
              .from(schema.automations)
              .where(eq(schema.automations.id, automationId))
              .limit(1);
            if (!row) return;
            await reportDefinitionAttention({
              rows: [row],
              check: definitionCheck,
              handle: definitionProblems,
              logger,
            });
          } catch (error) {
            logger.warn(
              `could not re-check automation ${automationId}: ${extractErrorMessage(error)}`,
            );
          }
        };
        const automationWrites: AutomationWrites = {
          ...baseWrites,
          create: async (args) => {
            const created = await baseWrites.create(args);
            await recheckDefinition(created.automation.id);
            return created;
          },
          update: async (args) => {
            const updated = await baseWrites.update(args);
            if (updated) await recheckDefinition(updated.automation.id);
            return updated;
          },
        };
        writesHolder.current = automationWrites;

        // Bind the DB-backed transition store to the registry (the extension
        // point impl registered in `register()` forwards through it). Model B:
        // the transition store owns the tx + `entity_transitions` log for
        // EVERY kind. Bound here in `init()` — after migrations have run — so
        // the table exists.
        const entityStore = createEntityStore(database);
        entityRegistry.setStore({ store: entityStore });

        // The runAs service account with its current rules and team roles (a
        // trusted S2S read), so whatever does not go through the bounded
        // client is still held to them.
        const resolveRunAsAccess = createRunAsAccessResolver({
          auth: clients.auth,
        });

        env.registerService({
          ref: automationTriggerConfigsRef,
          impl: createTriggerConfigReader({
            automationStore,
            triggerRegistry,
            resolveRunAsAccess,
          }),
        });

        // ─── Built-in triggers + actions ──────────────────────────────
        // automation-backend ships its own triggers/actions through the
        // same registries it exposes to other plugins; the registration
        // happens here in init() because the `notify_user` action needs
        // `rpcClient`. The ticks of the time triggers are consumed from
        // afterPluginsReady on, when every trigger and action is known.
        registerBuiltinTriggers({
          pluginMetadata,
          problemGates,
          registerTrigger: (trigger, metadata) => {
            triggerRegistry.register(trigger, metadata);
          },
        });
        actionRegistry.register(logAction, pluginMetadata);
        actionRegistry.register(notifyUserAction, pluginMetadata);
        actionRegistry.register(aiAnalyzeAction, pluginMetadata);
        artifactTypeRegistry.register(notifyUserArtifactType, pluginMetadata);
        artifactTypeRegistry.register(aiAnalysisArtifactType, pluginMetadata);
        artifactTypeRegistry.register(problemArtifactType, pluginMetadata);
        actionRegistry.register(
          createOpenProblemAction({ handle: automationProblems, loadAutomationName }),
          pluginMetadata,
        );
        actionRegistry.register(
          createCloseProblemAction({ handle: automationProblems, loadAutomationName }),
          pluginMetadata,
        );
        env.getExtensionPoint(configRegistryValidatorExtensionPoint).register(
          createActionConfigValidator({ actionRegistry }),
        );
        // Register this plugin's AI tools (propose/update/delete) into the AI
        // registry via the extension point - owned here, not in ai-backend.
        const aiToolExt = env.getExtensionPoint(aiToolExtensionPoint);
        for (const tool of buildAutomationAiTools()) {
          aiToolExt.register(tool);
        }
        // Templates for the problem lifecycle triggers (registered through the
        // extension point like every other plugin's, so CI validates them).
        const templateExt = env.getExtensionPoint(automationTemplateExtensionPoint);
        for (const template of problemAutomationTemplates) {
          templateExt.register(template);
        }
        // The automation-building playbook lives with the plugin that owns it.
        const aiScriptContextExt = env.getExtensionPoint(
          aiScriptContextExtensionPoint,
        );
        for (const context of AUTOMATION_SCRIPT_CONTEXTS) {
          aiScriptContextExt.register(context);
        }
        const upgradeNotices = env.getExtensionPoint(upgradeNoticeExtensionPoint);
        for (const notice of automationUpgradeNotices({ db: database })) {
          upgradeNotices.register(notice);
        }
        const aiGuidanceExt = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildAutomationGuidance()) {
          aiGuidanceExt.register(section);
        }

        const dispatchDeps: DispatchDeps = {
          logger,
          filters: filterRegistry,
          registries: {
            triggers: triggerRegistry,
            actions: actionRegistry,
            artifactTypes: artifactTypeRegistry,
          },
          artifactStore,
          runStore,
          runStateStore,
          dwellStore,
          windowStore,
          queueManager,
          requestQueueDrain,
          // Sensing-layer scope pre-resolution reads live health state
          // through this client. forPlugin is lazy; the actual RPC only
          // fires at evaluation time. NOTE: this is the trusted client used
          // for TRIGGER/CONDITION evaluation (event delivery), NOT for action
          // execution - actions run as the automation's `runAs` service
          // account via `rpcClientForApplication` below.
          // A live read, never a snapshot taken at init: the provider leaves
          // with its plugin on uninstall and a later one takes its place.
          get healthStateProvider() {
            return healthStateRegistry.current();
          },
          // Per-run application-scoped client factory: the engine builds the
          // run's client from the automation's `runAs` and threads it into
          // every action's `context.rpcClient`, so ALL action data access
          // authenticates as the bounded service account (never god mode).
          rpcClientForApplication: (applicationId) =>
            rpcClientAs({ applicationId }),
          resolveRunAsAccess,
          // `find_artifact` across automations reads only the automations the
          // runAs application may read (`automation.automation.read`, global
          // or through team grants) - the same RLAC as the UI. Fails closed.
          artifactReadScopeFor: async (applicationId) => {
            const enriched = await clients.auth.enrichApplicationPrincipal({
              applicationId,
            });
            if (!enriched) return EMPTY_READ_SCOPE;
            const auth = await env.getService(coreServices.auth);
            return resolveArtifactReadScope({
              principal: {
                kind: "application",
                id: applicationId,
                accessRules: enriched.accessRules,
              },
              resolveReadScope: (params) => auth.resolveReadScope(params),
            });
          },
          // Kind-agnostic entity resolver for reactive `wait_until` wake
          // re-evaluation (Model B): the registry routes each kind to its
          // plugin `read` accessor. Unknown kinds
          // yield `undefined` (enrichment leaves them unresolved, fail-open).
          // This is what lets a wait on `state.<kind>.<id>` (incident, slo, …)
          // re-evaluate correctly when that kind changes (not just health).
          entityResolverFor: (kind) => entityRegistry.entityResolverFor(kind),
          entityReadRequirements: (entity) =>
            entityRegistry.readRequirements(entity),
          // Outcome conditions resolve their target through the providers
          // (as the automation's runAs) and read state through the entity
          // registry above.
          outcomeConditions: {
            outcomes: outcomeRegistry,
            targets: targetProviderRegistry,
          },
          // Registry-backed resolution of provider-action deps (connection
          // store, secret resolver, ...) at execute time. Safe here because
          // dispatch only runs from afterPluginsReady onward, by which point
          // every service is registered. `env.getService` resolves through
          // the real ServiceRegistry and throws clearly on a missing ref.
          getService: assembleDispatchGetService({
            envGetService: env.getService,
          }),
          // Run-wide secret masking: the engine wraps each run's getService
          // to register resolved secrets here, and the run store masks step
          // / run output before persistence.
          secretRegistry,
          secretResolverRef: coreServices.secrets,
          connectionStoreRef,
          // Serialize the concurrency-mode check-then-create with a
          // transaction-scoped advisory lock (blocks until granted,
          // auto-releases at COMMIT) so racing fires can't double-run a
          // single-mode automation. Runs on the dedicated lock pool (lock held
          // there, work on the admin pool) so it can't starve the admin pool.
          withConcurrencyLock: <T>(key: string, fn: () => Promise<T>) =>
            advisoryLock.withXactLock({ key, fn }),
          // Outcome triggers: target membership is read as the automation's
          // run-as application (RLAC); first / all latches settle under a
          // per-trigger advisory lock.
          outcomes: {
            outcomes: outcomeRegistry,
            targets: targetProviderRegistry,
            readerForApplication: async (applicationId) => ({
              rpcClient: await rpcClientAs({ applicationId }),
            }),
            latchStore,
            withLatchLock: <T>(key: string, fn: () => Promise<T>) =>
              advisoryLock.withXactLock({ key, fn }),
          },
        };

        const router = createAutomationRouter({
          db: database,
          automationStore,
          writes: automationWrites,
          triggerRegistry,
          actionRegistry,
          artifactTypeRegistry,
          templateRegistry,
          dispatchDeps,
          signalService,
          logger,
          authClient: clients.auth,
          connectionDirectory: createIntegrationConnectionDirectory({
            rpcClient,
          }),
          actionConfigSecrets,
          attention: definitionProblems,
          // Outcome targets: registries + a reader bound to the caller, so a
          // target provider sees exactly what the caller may see.
          targets: {
            outcomeRegistry,
            targetRegistry: targetProviderRegistry,
            readerFor: createCallerTargetReader({
              rpcClient,
              rpcClientAs,
              rpcClientAsUser,
            }),
          },
        });
        // The run-retention get / update procedures are served by the platform.
        env.registerSettings({ definition: runRetentionSettings });
        rpc.registerRouter({ router, contract: automationContract });

        // Run retention: once a day ONE pod deletes finished runs (and their
        // steps and artifacts) older than the configured window. Live runs and
        // the newest artifact per context key are always kept.
        env.registerJob({
          ...runRetentionJob,
          run: async ({ logger: jobLogger }) => {
            await runRunRetention({
              db: typedDb,
              settings,
              logger: jobLogger,
            });
          },
        });

        // Contribute recently failed runs to triage: a Home issue on the
        // run's system (gated on `automation.read` per automation) and a
        // "My tasks" item for the automation's managers.
        const triageRunReader = createAutomationRunReader({ db: typedDb });
        env.getExtensionPoint(triageIssueSourceExtensionPoint).register(
          createAutomationTriageSource({
            reader: triageRunReader,
            notifier: triageRunNotifier,
          }),
        );
        env.getExtensionPoint(triageTaskSourceExtensionPoint).register(
          createAutomationTaskSource({
            reader: triageRunReader,
            resolver: createSystemAccessResolver(rpcClient),
          }),
        );

        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "list",
              label: "Manage automations",
              subtitle: "View, edit, enable, or disable automations",
              icon: "Workflow",
              shortcuts: ["meta+shift+a", "ctrl+shift+a"],
              route: resolveRoute(automationRoutes.routes.list),
              gate: { procedure: automationContract.listAutomations },
            },
            {
              id: "create",
              label: "Create automation",
              subtitle: "Build a new automation from triggers and actions",
              icon: "Plus",
              route: resolveRoute(automationRoutes.routes.create),
              gate: { procedure: automationContract.createAutomation },
            },
            {
              id: "runs",
              label: "Automation runs",
              subtitle: "Every automation run, newest first, filterable by outcome",
              icon: "ListChecks",
              route: resolveRoute(automationRoutes.routes.allRuns),
              gate: { procedure: automationContract.listRuns },
            },
            {
              id: "playground",
              label: "Template playground",
              subtitle: "Try automation templates with example values",
              icon: "Beaker",
              route: resolveRoute(automationRoutes.routes.playground),
              gate: { procedure: automationContract.listAutomations },
            },
          ],
        });

        // Stops the stalled-run sweeper timer, the trigger/entity-change
        // subscriptions and the queue consumers (an in-flight run job is
        // allowed to finish; an unfinished one is re-delivered to another pod
        // and recovered, never lost). Idempotent: shared by the graceful
        // process shutdown (hook) and the plugin removal (cleanup).
        const stopAutomation = runOnce(async () => {
          await stalledSweeper?.stopAndWait();
          await triggerSubscriptions?.dispose();
          await stage1Router?.dispose();
          await membershipSubscription?.();
          await entityChangedSubscriptions.disposeAll();
        });
        env.registerShutdownHook({
          name: "stop-automation",
          run: stopAutomation,
        });
        env.registerCleanup({ name: "stop-automation", run: stopAutomation });

        logger.debug("✅ Automation Backend initialized.");
        return {
          automationStore,
          dispatchDeps,
          actionConfigSecrets,
          advisoryLock,
          definitionCheck,
          definitionProblems,
        };
      },

      afterPluginsReady: async ({
        clients: { notification: notificationClient },
        database,
        logger,
        onHook,
        emitHook,
        rpcClient,
        initResult,
      }) => {
        // Automation problems notify about the automation (a follow target).
        // Registered over RPC: notification-backend depends on this plugin.
        try {
          await notificationClient.registerNotificationTarget(
            targetToRegistration(automationTarget),
          );
          await notificationClient.registerAlertType(
            alertTypeToRecord(automationProblemsAlertType),
          );
        } catch (error) {
          logger.warn(`Registering the automation problems alert type failed: ${String(error)}`);
        }
        const { automationStore: store, dispatchDeps: deps } = initResult;

        const triggers = triggerRegistry.getTriggers();
        const actions = actionRegistry.getActions();
        const artifactTypes = artifactTypeRegistry.getArtifactTypes();

        // Wire the deferred entity-change emitter to the real `emitHook`
        // (only injectable here — §3.7). Any change events buffered during
        // the init / afterPluginsReady window are flushed in order now, so
        // there is no silent no-emit gap.
        await entityChangeEmitter.wire((payload) =>
          emitHook({ hook: ENTITY_CHANGED_HOOK, payload }),
        );
        emitHookHolder.current = emitHook;
        emitRunChanged = (payload) =>
          emitHook({ hook: automationHooks.runChanged, payload });

        // Wire the public cross-plugin entity-change subscription service
        // (§6.1). Subscriptions registered by other plugins during their
        // register/init are bound to the real `onHook` now.
        entityChangedSubscriptions.wire({ onHook, logger });

        // Artifact lifecycle: an artifact type's `closesWhen` closes its open
        // artifacts when the tracked entity is done. One pod handles each
        // change (work-queue); the subscriptions are torn down with the
        // others in `disposeAll`. The boot reconcile gives older artifacts
        // their marker and closes those whose entity is already done; it is
        // idempotent and runs in the background so boot never waits on it.
        subscribeArtifactLifecycle({
          types: artifactTypes,
          onEntityChanged: entityChangedSubscriptions.onEntityChanged,
          store: deps.artifactStore,
          logger,
        });
        void reconcileLifecycleArtifacts({
          types: artifactTypes,
          store: deps.artifactStore,
          resolverFor: (kind) => entityRegistry.entityResolverFor(kind),
          logger,
        });

        logger.debug(
          `⚙️  Registered ${triggers.length} automation triggers${
            triggers.length > 0
              ? ": " + triggers.map((t) => t.qualifiedId).join(", ")
              : ""
          }`,
        );
        logger.debug(
          `⚙️  Registered ${actions.length} automation actions${
            actions.length > 0
              ? ": " + actions.map((a) => a.qualifiedId).join(", ")
              : ""
          }`,
        );
        logger.debug(
          `⚙️  Registered ${artifactTypes.length} artifact types${
            artifactTypes.length > 0
              ? ": " + artifactTypes.map((t) => t.qualifiedId).join(", ")
              : ""
          }`,
        );

        // Outcomes over an entity kind no plugin defined are dropped loudly
        // (the plugin owning the kind is missing, or the kind was renamed).
        const outcomeValidation = outcomeRegistry.validate({
          knownEntityKinds: entityRegistry.getKinds(),
        });
        for (const dropped of outcomeValidation.dropped) {
          logger.error(
            `❌ Automation outcome "${dropped.qualifiedId}" (from ${dropped.ownerPluginId}) dropped: ${dropped.reason}`,
          );
        }
        // Compile the surviving outcomes into entity-driven triggers + change
        // derivers BEFORE templates validate (a template may use one) and
        // before trigger subscriptions are set up.
        compileOutcomes({
          outcomes: outcomeRegistry.getOutcomes(),
          triggerRegistry,
          changeDerivers,
          logger,
        });
        logger.debug(
          `⚙️  ${outcomeRegistry.getOutcomes().length} automation outcome(s), ${targetProviderRegistry.getProviders().length} target provider(s)` +
            (outcomeValidation.dropped.length > 0
              ? ` (${outcomeValidation.dropped.length} dropped)`
              : ""),
        );
        // Every example-automation template is validated against the live
        // registries when it is asked for: catalog, health check and maintenance
        // register their actions only after this callback. A withheld template
        // is reported once: a missing capability (an optional integration is
        // not installed) WARNS, a drifted template (capabilities present but the
        // definition no longer validates) is an ERROR.
        const reportedTemplates = new Set<string>();
        templateRegistry.setValidator(async ({ templates }) => {
          const { valid, unavailable, invalid } = await validateTemplates({
            templates,
            triggerRegistry,
            actionRegistry,
            artifactTypes: artifactTypeRegistry,
            outcomes: { outcomes: outcomeRegistry, targets: targetProviderRegistry },
          });
          for (const { template, missing } of unavailable) {
            if (reportedTemplates.has(template.id)) continue;
            reportedTemplates.add(template.id);
            logger.warn(
              `⚠️  Automation template "${template.id}" withheld — requires capabilities not installed on this instance: ${missing.join(", ")}`,
            );
          }
          for (const { template, issues } of invalid) {
            if (reportedTemplates.has(template.id)) continue;
            reportedTemplates.add(template.id);
            logger.error(
              `❌ Automation template "${template.id}" is INVALID against the current capability registries (interface drift?). It will be withheld from the catalog. Issues: ${issues
                .map((i) => `${i.path.join(".")}: ${i.message}`)
                .join("; ")}`,
            );
          }
          return valid;
        });

        // Trigger fan-in: subscribe to every registered hook-backed
        // trigger in work-queue mode; instantiate setup-backed triggers
        // per referencing automation.
        triggerSubscriptions = await setupTriggerSubscriptions({
          deps,
          onHook,
          automationStore: store,
          logger,
        });

        // Cron and interval triggers: recurring jobs that follow the enabled
        // automations, and the worker that starts a run per tick.
        const timeTicks: WorkerHandle<BuiltinTriggerTickPayload> = env.registerWorker({
          ...builtinTriggerWorker,
          payload: BuiltinTriggerTickPayloadSchema,
          nameSchedules: async ({ scheduleIds }) =>
            nameTimeSchedules({ scheduleIds, automations: await store.listEnabled() }),
          handler: ({ data: { jobId }, job }) =>
            runTimeTriggerTick({
              jobId,
              pluginMetadata,
              fire: (args) =>
                fireForAutomation({
                  deps,
                  automationStore: store,
                  deliveryId: job.id,
                  ...args,
                }),
              cancel: (args) => timeTicks.queue.cancelRecurring(args),
              logger,
            }),
        });
        const timeSchedules = createTimeTriggerScheduler({
          queue: timeTicks.queue,
          pluginMetadata,
          listEnabled: () => store.listEnabled(),
          triggerIdOf: (trigger) => trigger.id ?? deriveTriggerId(trigger),
          logger,
        });
        env.registerJob({
          ...timeTriggerSchedulesJob,
          run: () => timeSchedules.reconcileAll(),
        });
        for (const [event, hook] of Object.entries({
          created: coreHooks.resourceCreated,
          updated: coreHooks.resourceUpdated,
          deleted: coreHooks.resourceDeleted,
        })) {
          onHook({
            hook,
            listener: async ({ resourceType, ids }) => {
              if (resourceType !== automationResourceTypes.automation) return;
              for (const automationId of ids) {
                await timeSchedules.reconcile({ automationId });
              }
            },
            options: {
              mode: "work-queue",
              workerGroup: `automation-time-schedules-${event}`,
              staleAfterSeconds: "never",
            },
          });
        }

        // Crash-safe delay: register the consumer that fires when a
        // scheduled queue job pops, resuming the suspended run.
        env.registerWorker(
          createDelayQueueWorker({
            deps,
            automationStore: store,
            logger,
          }),
        );
        env.registerWorker(
          createStepRetryQueueWorker({
            deps,
            automationStore: store,
            logger,
          }),
        );

        // `for:` dwell: register the consumer that fires when a dwell's
        // scheduled job pops, re-confirming state before starting the run.
        env.registerWorker(
          createDwellQueueWorker({
            deps,
            automationStore: store,
            logger,
          }),
        );

        // Reactive `wait_until` timeout timer: the consumer that fires when
        // a suspended wait's single deadline job pops, applying the
        // continue/fail-on-timeout policy. Reactive waits are otherwise woken
        // by Stage-1 routing on a relevant ENTITY_CHANGED (no polling).
        env.registerWorker(
          createWaitTimeoutQueueWorker({
            deps,
            automationStore: store,
            logger,
          }),
        );

        // Starts the runs that waited for the run before them (`queued` mode).
        env.registerWorker(createQueueDrainWorker({ deps, automationStore: store }));

        // Stage-2 dispatch fan-out: the consumer that runs each per-run
        // dispatch job enqueued by Stage-1 routing (reason: trigger →
        // dispatchTrigger; reason: wake → resume the suspended wait_until).
        env.registerWorker(
          createDispatchQueueWorker({
            deps,
            automationStore: store,
            changeDerivers,
            logger,
          }),
        );

        // Stage-1 routing: claim each ENTITY_CHANGED on the
        // `automation-entity-route` work-queue (exactly one instance), do
        // cheap indexed routing (wake-index intersection + trigger-event
        // derivation), and enqueue Stage-2 jobs.
        stage1Router = await startStage1Router({
          deps,
          automationStore: store,
          changeDerivers,
          onHook,
          logger,
        });

        // Target membership changes (group members, environment links, team
        // grants): one pod claims each and re-evaluates the first / all
        // outcome triggers, so latches follow membership. Changes reported
        // before now were buffered and are flushed on wiring.
        membershipSubscription = onHook({
          hook: TARGET_MEMBERSHIP_CHANGED_HOOK,
          listener: async (change, meta) => {
            await handleTargetMembershipChanged({
              deps,
              automationStore: store,
              change,
              deliveryId: meta?.eventId,
              // Waits on outcome CONDITIONS re-evaluate too.
              conditionEntityKinds: outcomeRegistry
                .getOutcomes()
                .filter((outcome) => outcome.shape === "state")
                .map((outcome) => outcome.entityKind),
            });
          },
          options: {
            mode: "work-queue",
            workerGroup: TARGET_MEMBERSHIP_WORKER_GROUP,
            // Can fire an "all of these systems" trigger.
            staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
          },
        });
        await membershipChanges.wire((change) =>
          emitHook({ hook: TARGET_MEMBERSHIP_CHANGED_HOOK, payload: change }),
        );

        // Restart safety + horizontal scaling: periodically scan for
        // runs whose heartbeat is older than the threshold and resume
        // them.
        stalledSweeper = startStalledSweeper({
          deps,
          automationStore: store,
          logger,
        });

        const scheduleSecretBackfill = () =>
          scheduleActionConfigSecretBackfill({
            db: database,
            secrets: initResult.actionConfigSecrets,
            advisoryLock: initResult.advisoryLock,
            logger,
          });

        // One-time migration: pull legacy `webhook_subscriptions` rows
        // via the integration-backend service RPC and translate each
        // into an automation. Converted rows are recorded and skipped, so this
        // is safe to run on every boot; the lock lets one instance do it at a
        // time. Failures are recorded for admin review via the
        // `listMigrationFailures` RPC.
        await runUpgradeStep({
          name: "Turning webhook subscriptions into automations",
          logger,
          run: createWebhookSubscriptionStep({
            advisoryLock: initResult.advisoryLock,
            convertSubscriptions: () =>
              runWebhookSubscriptionMigration({ db: database, rpcClient, logger, emitHook }),
            upgradeDefinitions: () =>
              runDefinitionUpgradeMigration({ db: database, logger, emitHook }),
            scheduleSecretBackfill,
          }),
        });

        // Permissions a release started to ask of steps that automations
        // already use (the AI step), noted by its migration.
        await runUpgradeStep({
          name: "Giving AI steps their permission",
          logger,
          run: () =>
            grantPendingRules({
              db: database,
              authClient: rpcClient.forPlugin(AuthApi),
              logger,
            }),
        });

        // Definition upgrades (legacy flapping trigger -> windowed
        // system_health_changed, clear_system `.window` -> `.cleared_windows`,
        // ...): every stored automation is brought to the current shape. The
        // GitOps reconcile applies the same registry to imported specs.
        // Idempotent, so it is safe to run on every boot.
        await runUpgradeStep({
          name: "Bringing stored automations to the current format",
          logger,
          run: () =>
            runDefinitionUpgradeMigration({ db: database, logger, emitHook }),
        });

        // Tell the admin which stored automations can never run as written
        // (a field a trigger no longer has, a removed action), without them
        // opening the editor. The registries are complete here. One pod does
        // the scan; the answer lives in the shared problem store, so every
        // pod reads the same. Idempotent, fail-open.
        await runUpgradeStep({
          name: "Checking stored automations for things that no longer exist",
          logger,
          run: async () => {
            const { advisoryLock, definitionCheck, definitionProblems } = initResult;
            const lock = await advisoryLock.tryAcquire("automation-definition-attention-scan");
            if (!lock) return;
            try {
              const rows = await database
                .select({
                  id: schema.automations.id,
                  name: schema.automations.name,
                  definition: schema.automations.definition,
                })
                .from(schema.automations);
              const result = await reportDefinitionAttention({
                rows,
                check: definitionCheck,
                handle: definitionProblems,
                logger,
              });
              logger.info(
                `checked ${result.checked} stored automation(s): ${result.broken} need attention, ${result.cleared} fixed`,
              );
            } finally {
              await lock.release();
            }
          },
        });

        // Move inline action-config secrets written before the extraction
        // channel (and by the webhook-subscription migration above) into the
        // internal secret store. Idempotent, advisory-locked, fail-open.
        scheduleSecretBackfill();

        logger.debug("✅ Automation Backend afterPluginsReady complete.");
      },
    });
  },
});

// ─── Public surface ──────────────────────────────────────────────────────
//
// The contract (extension points, define* helpers, definition types, hooks)
// lives in `@checkstack/automation-backend-api`. This package exports only the
// plugin and the test harness a contributor runs against its own templates.
export {
  collectOutcomeSpecs,
  validateTemplateContributions,
  type TemplateHarnessContribution,
} from "./template-harness";
export type { TemplateValidationResult } from "./validate-templates";
