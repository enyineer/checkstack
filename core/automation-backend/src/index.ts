import { createTriggerConfigReader } from "./trigger-config-reader";
import { problemAutomationTemplates } from "./problem-templates";
import { secretReferenceExtensionPoint } from "@checkstack/secrets-backend";
import { createAutomationSecretReferenceContributor } from "./secret-usage-contributor";
import {
  createBackendPlugin,
  coreServices,
  runOnce,
  type SafeDatabase,
  containsPattern,
  notificationResourceAccessExtensionPoint,
} from "@checkstack/backend-api";
import { createAutomationNotificationAccessResolver } from "./notification-access";
import {
  automationAccess,
  automationResource,
  automationCapabilities,
  automationContract,
  automationRoutes,
  pluginMetadata,
  runRetentionSettings,
} from "@checkstack/automation-common";
import {
  EMPTY_READ_SCOPE,
  resolveRoute,
  extractErrorMessage,
} from "@checkstack/common";
import { eq, inArray, ilike } from "drizzle-orm";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import {
  createDefaultFilterRegistry,
  type FilterRegistry,
} from "@checkstack/template-engine";
import {
  AutomationHealthStateRegistry,
  automationHealthStateExtensionPoint,
} from "./health-state-provider";
import { AuthApi } from "@checkstack/auth-common";
import { NotificationApi, alertTypeToRecord, targetToRegistration } from "@checkstack/notification-common";
import { problemsExtensionPoint } from "@checkstack/problems-backend";
import {
  automationAccess as automationRules,
  automationProblem,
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
import { entityKindExtensionPoint } from "@checkstack/gitops-backend";
import {
  aiToolExtensionPoint,
  aiGuidanceExtensionPoint,
} from "@checkstack/ai-backend";
import {
  buildAutomationAiTools,
  buildAutomationGuidance,
} from "./ai/register-ai-tools";
import {
  createSystemAccessResolver,
  createTriageChangeNotifier,
  triageIssuesExtensionPoint,
  triageTasksExtensionPoint,
} from "@checkstack/triage-backend";
import {
  createAutomationRunReader,
  createAutomationTaskSource,
  createAutomationTriageSource,
} from "./triage-source";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import {
  reconcileAutomation,
  deleteAutomationEntity,
} from "./gitops-kinds";
import { automationKindDocs } from "./gitops-kind-docs";
import { registerAutomationGitOpsDocumentation } from "./gitops-docs";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";

import { createTriggerRegistry } from "./trigger-registry";
import { createActionRegistry } from "./action-registry";
import { createArtifactTypeRegistry } from "./artifact-type-registry";
import { createArtifactStore } from "./artifact-store";
import {
  reconcileLifecycleArtifacts,
  subscribeArtifactLifecycle,
} from "./artifact-lifecycle";
import { resolveArtifactReadScope } from "./dispatch/find-artifact";
import { createAutomationStore } from "./automation-store";
import {
  backfillActionConfigSecrets,
  createActionConfigSecrets,
  withActionConfigSecrets,
} from "./action-config-secret-store";
import { createAutomationRouter } from "./router";
import { runWebhookSubscriptionMigration } from "./migration/from-webhook-subscriptions";
import { runDefinitionUpgradeMigration } from "./migration/definition-upgrades";
import { createDelayQueueWorker } from "./dispatch/delay-queue";
import { createDwellQueueWorker } from "./dispatch/dwell-queue";
import { createWaitTimeoutQueueWorker } from "./dispatch/wait-timeout-queue";
import { createDispatchQueueWorker } from "./dispatch/stage2-dispatch";
import {
  startStage1Router,
  type Stage1Router,
} from "./dispatch/stage1-router";
import { createDwellStore } from "./dispatch/dwell-store";
import { createWindowStore } from "./dispatch/window-store";
import { createRunStore } from "./dispatch/run-state";
import { automationHooks } from "./hooks";
import { createRunStateStore } from "./dispatch/run-state-store";
import { createRunSecretRegistry } from "./dispatch/run-secret-registry";
import {
  SECRET_RESOLVER_REF_ID,
  CONNECTION_STORE_REF_ID,
} from "./dispatch/secret-ref-ids";
import {
  startStalledSweeper,
  type StalledSweeper,
} from "./dispatch/stalled-sweeper";
import {
  setupTriggerSubscriptions,
  type TriggerSubscriptions,
} from "./dispatch/trigger-subscriber";
import type { DispatchDeps } from "./dispatch/types";
import { assembleDispatchGetService } from "./dispatch/assemble-get-service";
import {
  automationActionExtensionPoint,
  automationArtifactStoreRef,
  automationTriggerConfigsRef,
  automationArtifactTypeExtensionPoint,
  automationFilterExtensionPoint,
  automationRegistriesRef,
  automationTemplateExtensionPoint,
  automationTriggerExtensionPoint,
  automationOutcomeExtensionPoint,
  automationTargetProviderExtensionPoint,
} from "./extension-points";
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
  runBuiltinTriggerTick,
  registerBuiltinTriggers,
  BuiltinTriggerTickPayloadSchema,
} from "./builtin-triggers";
import { builtinTriggerWorker, runRetentionJob } from "./jobs";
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
import { toTriggerDefinition } from "./entity/entity-triggers";
import { entityChangeRegistration } from "./entity/entity-change-registration";
import {
  notifyUserAction,
  logAction,
  notifyUserArtifactType,
} from "./builtin-actions";
import { aiAnalyzeAction, aiAnalysisArtifactType } from "./ai-action";
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend";
import { automationRunsCounter } from "./usage-counter";
import * as schema from "./schema";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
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
    const filterRegistry: FilterRegistry = createDefaultFilterRegistry();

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
    let emitRunChanged:
      | ((payload: { runId: string; contextKey: string }) => Promise<void>)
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

    const automationRegistration = env.registerResource(automationResource);
    env.registerCapabilities(Object.values(automationCapabilities));

    // Phase 1: register the entity extension point so other plugins can
    // resolve it and call `defineEntity` during their own register/init.
    env.registerExtensionPoint(entityExtensionPoint, ({ plugin }) => ({
      defineEntity: (input) => {
        const triggers = input.triggers ?? [];
        // Validates that every trigger is defined for THIS entity kind.
        const registration = entityChangeRegistration({
          pluginId: plugin.pluginId,
          entity: input,
          triggers,
          toPayload: input.toPayload,
        });
        const handle = entityRegistry.defineEntity(input);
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
      declareNonReactiveState: entityRegistry.declareNonReactiveState,
      onEntityChanged: entityChangedSubscriptions.onEntityChanged,
    }));

    env.registerExtensionPoint(automationTriggerExtensionPoint, ({ plugin }) => ({
      register: (definition) => {
        triggerRegistry.register(definition, plugin);
      },
    }));

    env.registerExtensionPoint(automationActionExtensionPoint, ({ plugin }) => ({
      register: (definition) => {
        actionRegistry.register(definition, plugin);
      },
    }));

    env.registerExtensionPoint(
      automationArtifactTypeExtensionPoint,
      ({ plugin }) => ({
        register: (definition) => {
          artifactTypeRegistry.register(definition, plugin);
        },
      }),
    );

    env.registerExtensionPoint(automationTemplateExtensionPoint, ({ plugin }) => ({
      register: (template) => {
        templateRegistry.register(template, plugin);
      },
    }));

    env.registerExtensionPoint(automationOutcomeExtensionPoint, ({ plugin }) => ({
      register: (spec) => {
        outcomeRegistry.register(spec, plugin);
      },
    }));

    env.registerExtensionPoint(
      automationTargetProviderExtensionPoint,
      ({ plugin }) => ({
        register: (provider) => {
          targetProviderRegistry.register(provider, plugin);
        },
        membershipChanged: (change) => membershipChanges.notify(change),
      }),
    );

    // automation-backend ships no templates of its own: each template is
    // contributed by the plugin that owns its capability (see the templates
    // developer guide), so the platform never names a domain plugin's ids.

    // Plugin-contributed filters. A contributor may call in before this
    // plugin's init (buffered by the extension point) or after it (during its
    // own init), so filters that arrive before a logger exists wait in
    // `pendingFilters` and are flushed by `init()`; later ones apply at once.
    // A filter that would shadow an existing one is skipped with a warning.
    const pendingFilters: Array<{
      name: string;
      filter: Parameters<FilterRegistry["register"]>[1];
      pluginId: string;
    }> = [];
    let filterLogger: { warn: (message: string) => void } | undefined;
    const applyFilter = (pf: (typeof pendingFilters)[number]) => {
      if (filterRegistry.has(pf.name)) {
        filterLogger?.warn(
          `Plugin ${pf.pluginId} tried to register filter "${pf.name}" which already exists; skipping.`,
        );
        return;
      }
      filterRegistry.register(pf.name, pf.filter);
    };
    env.registerExtensionPoint(automationFilterExtensionPoint, ({ plugin }) => ({
      register: (definition) => {
        const pf = {
          name: definition.name,
          filter: definition.filter,
          pluginId: plugin.pluginId,
        };
        if (filterLogger) applyFilter(pf);
        else pendingFilters.push(pf);
      },
    }));

    // Live health state for the sensing layer is CONTRIBUTED by the plugin that
    // owns health checks (automation imports no health-check package). Buffered
    // here; `current()` is undefined on installs without one (fail-open).
    const healthStateRegistry = new AutomationHealthStateRegistry();
    env.registerExtensionPoint(
      automationHealthStateExtensionPoint,
      () => healthStateRegistry,
    );

    env.registerInit({
      clients: { auth: AuthApi, notification: NotificationApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        rpcClientAs: coreServices.rpcClientAs,
        rpcClientAsUser: coreServices.rpcClientAsUser,
        queueManager: coreServices.queueManager,
        signalService: coreServices.signalService,
        advisoryLock: coreServices.advisoryLock,
        settings: coreServices.settings,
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
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(automationTourContribution);
        // Opt-in anonymous usage reporting (see usage-reporting-backend).
        automationRunsCounter.current = env
          .getExtensionPoint(usageMetricsExtensionPoint)
          .register({ kind: "counter", name: "runs_started" });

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
        const problemsPoint = env.getExtensionPoint(problemsExtensionPoint);
        const runFailingProblems = problemsPoint.register(automationRunFailingProblem, {
          notify: async (context) => {
            const managerUserIds = await clients.auth.listUsersWithAccessRule({
              accessRule: automationRules.manage.qualifiedId,
            });
            await clients.notification.notifyFollowers(
              buildRunFailingDispatch({ context, managerUserIds }),
            );
          },
        });
        const automationProblems = problemsPoint.register(automationProblem, {
          notify: async (context) => {
            await clients.notification.notifyFollowers(
              buildAutomationProblemDispatch({ context }),
            );
          },
        });
        const reportRunOutcome = createRunFailingReporter({
          handle: runFailingProblems,
          loadAutomationName,
        });
        // A deleted automation takes its problems with it.
        const deleteProblemsOf = async (automationId: string) => {
          await runFailingProblems.deleteForSubject({ automationId });
          await automationProblems.deleteForSubject({ automationId });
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

        // GitOps `Automation` kind.
        const kindRegistry = env.getExtensionPoint(entityKindExtensionPoint);
        kindRegistry.register({
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Automation",
          specSchema: AutomationDefinitionSchema,
          docs: automationKindDocs,
          reconcile: async ({ entity, existingEntityId, context }) => {
            return reconcileAutomation(typedDb, {
              entity,
              existingEntityId,
              logger: context.logger,
              secrets: actionConfigSecrets,
              addWarning: context.addWarning,
            });
          },
          delete: async ({ entityId, context }) => {
            await deleteAutomationEntity(typedDb, {
              entityId,
              logger: context.logger,
              secrets: actionConfigSecrets,
            });
            // Only when the row is really gone (an operator-owned row is kept).
            if (entityId && (await loadAutomationName(entityId)) === null) {
              await deleteProblemsOf(entityId);
            }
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

        // Resolve/search automations by name for the Teams admin UI (team
        // grants are stored as opaque automation.automation:<id> rows). Lets
        // the auth backend render grants by name and power the grant picker
        // without depending on automation.
        automationRegistration.provide({
          resolver: {
          resolveNames: async (ids) => {
            if (ids.length === 0) return new Map();
            const rows = await typedDb
              .select({
                id: schema.automations.id,
                name: schema.automations.name,
              })
              .from(schema.automations)
              .where(inArray(schema.automations.id, ids));
            return new Map(rows.map((r) => [r.id, r.name]));
          },
          search: async (query, limit) => {
            const rows = await typedDb
              .select({
                id: schema.automations.id,
                name: schema.automations.name,
              })
              .from(schema.automations)
              .where(ilike(schema.automations.name, containsPattern(query)))
              .limit(limit);
            return rows;
          },
          },
        });

        // Run-scoped secret registry: created in `register()` (the SAME
        // instance) so it accumulates every secret value resolved during a
        // run and every persistence choke point (run store step/run output,
        // run-state scope snapshot, artifact data, AND run-originated entity
        // writes) masks before write.
        const artifactStore = createArtifactStore(database, secretRegistry);
        const runStore = createRunStore(
          database,
          logger,
          secretRegistry,
          ({ runId, automationId, contextKey, status, errorMessage, triggerEventId }) => {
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
            if (status !== "running" && status !== "waiting") {
              triageRunNotifier.notify(
                contextKey ? { systemIds: [contextKey] } : {},
              );
            }
            // System-scoped runs refresh the system hub's recent runs. Bound
            // in afterPluginsReady; runs before that are not announced.
            if (contextKey === null) return;
            void emitRunChanged?.({ runId, contextKey })?.catch((error) => {
              logger.warn(`automation run.changed hook failed: ${String(error)}`);
            });
          },
        );
        const runStateStore = createRunStateStore(
          database,
          advisoryLock,
          secretRegistry,
        );
        const dwellStore = createDwellStore(database);
        const windowStore = createWindowStore(database);
        // Outcome-trigger latches (behavior first / all). The store decorator
        // drops them when an automation's trigger changes or it is disabled.
        const latchStore = createLatchStore(database);
        const latchCleanedStore = withOutcomeLatchCleanup({
          store: withActionConfigSecrets({
            store: createAutomationStore(database),
            secrets: actionConfigSecrets,
          }),
          latchStore,
          logger,
        });
        const automationStore: typeof latchCleanedStore = {
          ...latchCleanedStore,
          delete: async (id) => {
            await latchCleanedStore.delete(id);
            await deleteProblemsOf(id);
          },
        };

        // Bind the DB-backed transition store to the registry (the extension
        // point impl registered in `register()` forwards through it). Model B:
        // the transition store owns the tx + `entity_transitions` log for
        // EVERY kind. Bound here in `init()` — after migrations have run — so
        // the table exists.
        const entityStore = createEntityStore(database);
        entityRegistry.setStore({ store: entityStore });

        env.registerService(automationArtifactStoreRef, artifactStore);
        env.registerService(
          automationTriggerConfigsRef,
          createTriggerConfigReader({ automationStore }),
        );
        env.registerService(automationRegistriesRef, {
          triggers: triggerRegistry,
          actions: actionRegistry,
          artifactTypes: artifactTypeRegistry,
          outcomes: outcomeRegistry,
          targets: targetProviderRegistry,
        });

        // ─── Built-in triggers + actions ──────────────────────────────
        // automation-backend ships its own triggers/actions through the
        // same registries it exposes to other plugins; the registration
        // happens here in init() because the trigger setup needs
        // `queueManager` and the `notify_user` action needs
        // `rpcClient`. The shared consumer for built-in trigger ticks
        // is started here too — by the time `setupTriggerSubscriptions`
        // calls each trigger's `setup()` in afterPluginsReady, the
        // consumer is already draining the queue.
        registerBuiltinTriggers({
          queueManager,
          pluginMetadata,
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
        env.registerWorker({
          ...builtinTriggerWorker,
          payload: BuiltinTriggerTickPayloadSchema,
          handler: (data) => runBuiltinTriggerTick({ data, logger }),
        });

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
        const aiGuidanceExt = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildAutomationGuidance()) {
          aiGuidanceExt.register(section);
        }

        // Flush the filters contributed before init; later ones apply directly.
        filterLogger = logger;
        for (const pf of pendingFilters.splice(0)) applyFilter(pf);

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
          // Sensing-layer scope pre-resolution reads live health state
          // through this client. forPlugin is lazy; the actual RPC only
          // fires at evaluation time. NOTE: this is the trusted client used
          // for TRIGGER/CONDITION evaluation (event delivery), NOT for action
          // execution - actions run as the automation's `runAs` service
          // account via `rpcClientForApplication` below.
          healthStateProvider: healthStateRegistry.current(),
          // Per-run application-scoped client factory: the engine builds the
          // run's client from the automation's `runAs` and threads it into
          // every action's `context.rpcClient`, so ALL action data access
          // authenticates as the bounded service account (never god mode).
          rpcClientForApplication: rpcClientAs,
          // Resolve the runAs service account's effective access rules (a
          // trusted S2S read of the app's own rules) so the engine can enforce
          // each action's `requiredAccessRules` against the bounded principal -
          // the only authz point for integration actions, which resolve
          // credentials through a trusted service rather than the bounded client.
          resolveRunAsAccessRules: async (applicationId) => {
            const enriched = await clients.auth
              .enrichApplicationPrincipal({ applicationId });
            return enriched?.accessRules ?? [];
          },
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
          secretResolverRefId: SECRET_RESOLVER_REF_ID,
          connectionStoreRefId: CONNECTION_STORE_REF_ID,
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
              rpcClient: await rpcClientAs(applicationId),
            }),
            latchStore,
            withLatchLock: <T>(key: string, fn: () => Promise<T>) =>
              advisoryLock.withXactLock({ key, fn }),
          },
        };

        const router = createAutomationRouter({
          db: database,
          automationStore,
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
        env.registerSettings(runRetentionSettings);
        rpc.registerRouter(router, automationContract);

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
        env.getExtensionPoint(triageIssuesExtensionPoint).register(
          createAutomationTriageSource({
            reader: triageRunReader,
            notifier: triageRunNotifier,
          }),
        );
        env.getExtensionPoint(triageTasksExtensionPoint).register(
          createAutomationTaskSource({
            reader: triageRunReader,
            resolver: createSystemAccessResolver(rpcClient),
          }),
        );

        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "list",
              title: "Manage automations",
              subtitle: "View, edit, enable, or disable automations",
              iconName: "Workflow",
              shortcuts: ["meta+shift+a", "ctrl+shift+a"],
              route: resolveRoute(automationRoutes.routes.list),
              requiredAccessRules: [automationAccess.read],
            },
            {
              id: "create",
              title: "Create automation",
              subtitle: "Build a new automation from triggers and actions",
              iconName: "Plus",
              route: resolveRoute(automationRoutes.routes.create),
              requiredAccessRules: [automationAccess.manage],
            },
            {
              id: "runs",
              title: "Automation runs",
              subtitle: "Every automation run, newest first, filterable by outcome",
              iconName: "ListChecks",
              route: resolveRoute(automationRoutes.routes.allRuns),
              requiredAccessRules: [automationAccess.read],
            },
            {
              id: "playground",
              title: "Template playground",
              subtitle: "Test automation templates against a sample payload",
              iconName: "Beaker",
              route: resolveRoute(automationRoutes.routes.playground),
              requiredAccessRules: [automationAccess.read],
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
        env.registerCleanup(stopAutomation);

        logger.debug("✅ Automation Backend initialized.");
        return { automationStore, dispatchDeps, actionConfigSecrets, advisoryLock };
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
          emitHook(ENTITY_CHANGED_HOOK, payload),
        );
        emitRunChanged = (payload) =>
          emitHook(automationHooks.runChanged, payload);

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
        // Validate every registered example-automation template against the
        // now fully-populated live registries. Templates whose capabilities
        // aren't installed are skipped silently; templates that reference a
        // DRIFTED action/trigger/artifact interface are logged loudly and
        // withheld, so a stale template can never reach an operator.
        const templateValidation = await validateTemplates({
          templates: templateRegistry.list(),
          triggerRegistry,
          actionRegistry,
          artifactTypes: artifactTypeRegistry,
          outcomes: { outcomes: outcomeRegistry, targets: targetProviderRegistry },
        });
        // A withheld template is never silent: a missing-capability template
        // (an optional integration is not installed) WARNS so an operator can
        // see why it is absent, and a drifted template (capabilities present
        // but the definition no longer validates) is an ERROR.
        for (const { template, missing } of templateValidation.unavailable) {
          logger.warn(
            `⚠️  Automation template "${template.id}" withheld — requires capabilities not installed on this instance: ${missing.join(", ")}`,
          );
        }
        for (const { template, issues } of templateValidation.invalid) {
          logger.error(
            `❌ Automation template "${template.id}" is INVALID against the current capability registries (interface drift?). It will be withheld from the catalogue. Issues: ${issues
              .map((i) => `${i.path.join(".")}: ${i.message}`)
              .join("; ")}`,
          );
        }
        templateRegistry.setValidated(templateValidation.valid);

        logger.debug(
          `⚙️  ${templateValidation.valid.length} automation template(s) available` +
            ` (${templateValidation.unavailable.length} unavailable, ${templateValidation.invalid.length} invalid)`,
        );

        // Trigger fan-in: subscribe to every registered hook-backed
        // trigger in work-queue mode; instantiate setup-backed triggers
        // per referencing automation.
        triggerSubscriptions = await setupTriggerSubscriptions({
          deps,
          onHook,
          automationStore: store,
          logger,
        });

        // Crash-safe delay: register the consumer that fires when a
        // scheduled queue job pops, resuming the suspended run.
        env.registerWorker(
          createDelayQueueWorker({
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
        membershipSubscription = onHook(
          TARGET_MEMBERSHIP_CHANGED_HOOK,
          async (change) => {
            await handleTargetMembershipChanged({
              deps,
              automationStore: store,
              change,
              logger,
              // Waits on outcome CONDITIONS re-evaluate too.
              conditionEntityKinds: outcomeRegistry
                .getOutcomes()
                .filter((outcome) => outcome.shape === "state")
                .map((outcome) => outcome.entityKind),
            });
          },
          {
            mode: "work-queue",
            workerGroup: TARGET_MEMBERSHIP_WORKER_GROUP,
          },
        );
        await membershipChanges.wire((change) =>
          emitHook(TARGET_MEMBERSHIP_CHANGED_HOOK, change),
        );

        // Restart safety + horizontal scaling: periodically scan for
        // runs whose heartbeat is older than the threshold and resume
        // them under an advisory lock.
        stalledSweeper = startStalledSweeper({
          deps,
          automationStore: store,
          logger,
        });

        // One-time migration: pull legacy `webhook_subscriptions` rows
        // via the integration-backend service RPC and translate each
        // into an automation. Already-migrated rows (matched on
        // `managed_by`) are skipped, so this is safe to run on every
        // boot. Failures are recorded for admin review via the
        // `listMigrationFailures` RPC.
        try {
          await runWebhookSubscriptionMigration({
            db: database,
            rpcClient,
            logger,
          });
        } catch (error) {
          logger.error(
            `Subscription migration failed unexpectedly: ${extractErrorMessage(error, "unknown error")}`,
          );
        }

        // Definition upgrades (legacy flapping trigger -> windowed
        // system_health_changed, clear_system `.window` -> `.cleared_windows`,
        // ...): every stored automation is brought to the current shape. The
        // GitOps reconcile applies the same registry to imported specs.
        // Idempotent, so it is safe to run on every boot.
        try {
          await runDefinitionUpgradeMigration({ db: database, logger });
        } catch (error) {
          logger.error(
            `Automation definition upgrade failed unexpectedly: ${extractErrorMessage(error, "unknown error")}`,
          );
        }

        // Move inline action-config secrets written before the extraction
        // channel (and by the webhook-subscription migration above) into the
        // internal secret store. Idempotent, advisory-locked, fail-open.
        try {
          await backfillActionConfigSecrets({
            db: database,
            secrets: initResult.actionConfigSecrets,
            advisoryLock: initResult.advisoryLock,
            logger,
          });
        } catch (error) {
          logger.error(
            `Action-config secrets backfill failed unexpectedly: ${extractErrorMessage(error, "unknown error")}`,
          );
        }

        logger.debug("✅ Automation Backend afterPluginsReady complete.");
      },
    });
  },
});

// ─── Re-exports for consumer plugins ─────────────────────────────────────

export {
  automationTriggerExtensionPoint,
  automationActionExtensionPoint,
  automationArtifactTypeExtensionPoint,
  automationRegistriesRef,
  automationArtifactStoreRef,
  automationTriggerConfigsRef,
  automationTemplateExtensionPoint,
  automationFilterExtensionPoint,
  automationOutcomeExtensionPoint,
  automationTargetProviderExtensionPoint,
  type AutomationFilterExtensionPoint,
  type AutomationOutcomeExtensionPoint,
  type AutomationTargetProviderExtensionPoint,
} from "./extension-points";

// Outcomes and target providers (contracts frozen; outcome conditions are
// evaluated through outcomes/outcome-conditions.ts).
export type {
  AutomationTargetProvider,
  EventOutcomeSpec,
  OutcomeAnchor,
  OutcomeEntityState,
  OutcomeSpec,
  RegisteredOutcome,
  StateOutcomeSpec,
  TargetDimension,
  TargetReader,
  TargetSystemsResolution,
} from "./outcomes/outcome-types";
export type {
  CatalogOutcome,
  DroppedOutcome,
  OutcomeRegistry,
} from "./outcomes/outcome-registry";
export {
  defineOutcome,
  DEFINED_OUTCOME,
  type DefinedOutcome,
  type DefinedStateOutcome,
  type DefinedEventOutcome,
  type EventOutcomeDefinition,
  type OutcomeDefinition,
  type StateOutcomeDefinition,
} from "./outcomes/define-outcome";
export type {
  RegisteredTargetProvider,
  TargetProviderRegistry,
} from "./outcomes/target-registry";
export {
  matchTargetMembership,
  resolveTarget,
  type ResolvedTarget,
  type ResolvedTargetPart,
  type TargetProviderLookup,
} from "./outcomes/target-resolver";
export {
  automationHealthStateExtensionPoint,
  type AutomationHealthState,
  type AutomationHealthStateProvider,
} from "./health-state-provider";

// Entity state machine — the typed path to reactive state. The internal
// ENTITY_CHANGED hook is intentionally NOT re-exported (§6.1).
export { entityExtensionPoint } from "./entity";
export { automationHooks } from "./hooks";
export {
  withEntityWrite,
  withEntityRemove,
  defineEntityTrigger,
  defineEntityType,
  deriveEntityTriggerEvents,
  entityTriggerPayload,
  parseEntityChange,
  entityChangeRegistration,
  DEFINED_ENTITY_TRIGGER,
} from "./entity";
export type {
  EntityExtensionPoint,
  DefineEntity,
  DefineEntityInput,
  DeclareNonReactiveState,
  DeclareNonReactiveStateInput,
  EntityHandle,
  EntityMutationOpts,
  EntityRead,
  MutateInput,
  RemoveInput,
  EntityTx,
  EntityChangePayloadMapper,
  EntityTriggerSpec,
  AnyEntityTriggerSpec,
  DefinedEntityTrigger,
  EntityTriggerPayloadResult,
  EntityType,
  EntityStateOf,
  EntityChangeOf,
  ParsedEntityChange,
  OnEntityChanged,
  OnEntityChangedInput,
  EntityChangedHandler,
  EntityChangedDelivery,
  EntityChangedUnsubscribe,
} from "./entity";

// The validated entity-change payload (Phase 4 derivers + cross-plugin
// consumers type against this). Re-exported from automation-common so a
// domain plugin needs only the automation-backend dependency.
export type { EntityChanged } from "@checkstack/automation-common";
export {
  defineArtifactType,
  defineAction,
  defineTrigger,
  readConsumedArtifact,
  DEFINED_ACTION,
  DEFINED_TRIGGER,
} from "./action-types";
// Typed entity references for artifact and trigger payload schemas (a
// `catalog.system` ref on a trigger payload makes the trigger provide the
// run's subject). Re-exported so a domain plugin needs only automation-backend.
export {
  entityRef,
  entityRefArray,
  extractEntityRefs,
  type EntityRefKind,
} from "@checkstack/automation-common";
export { setRunSubjectFromArtifact } from "./dispatch/run-subject";

export type {
  TriggerDefinition,
  ActionDefinition,
  ArtifactTypeDefinition,
  ArtifactClosesWhen,
  ArtifactLifecycle,
  StringFieldOf,
  ActionExecutionContext,
  ActionRunScope,
  ActionResult,
  DryRunReport,
  DefinedAction,
  DefinedActionOf,
  DefinedTrigger,
  DefinedTriggerOf,
  RegisteredTrigger,
  RegisteredAction,
  RegisteredArtifactType,
  TriggerSetupFn,
  TriggerTeardown,
} from "./action-types";

export {
  dryRunPlan,
  dryRunProblems,
  redactHeaders,
  redactSecretsInText,
  REDACTED,
} from "./dry-run";

export type { ArtifactStore, PersistedArtifact } from "./artifact-store";
export type { TriggerRegistry } from "./trigger-registry";
export type { ActionRegistry } from "./action-registry";
export type { ArtifactTypeRegistry } from "./artifact-type-registry";
export type { AutomationRegistries } from "./extension-points";
export type { AutomationStore } from "./automation-store";
export type {
  AutomationTriggerConfigReader,
  EnabledTriggerConfig,
} from "./trigger-config-reader";
export type { LoadedAutomation } from "./dispatch/types";

// Automation templates: the helpers a plugin uses to contribute its own
// templates (re-exported so a domain plugin needs only automation-backend),
// the platform primitives' qualified ids, and the validation harness a
// contributor runs in its own tests.
export {
  defineAutomationTemplate,
  qualifiedCapabilityId,
  type AutomationTemplateInput,
} from "@checkstack/automation-common";
export { automationPrimitiveIds } from "./template-ids";
export {
  collectOutcomeSpecs,
  validateTemplateContributions,
  type TemplateHarnessContribution,
} from "./template-harness";
export type { TemplateValidationResult } from "./validate-templates";
