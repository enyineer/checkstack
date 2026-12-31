import { notificationFollowExtensionPoint, notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";
import { hostServices } from "@checkstack/backend-api/host";
import {
  runUpgradeStep, createBackendPlugin, coreServices, runOnce, type SafeDatabase, containsPattern, configRegistryValidatorExtensionPoint } from "@checkstack/backend-api";
import { moveClearSourceSecrets } from "./clear-secret-backfill";
import { markSourcesOfMissingSatellites } from "./satellite/removed";
import { SatelliteApi } from "@checkstack/satellite-common";
import { createTelemetryConfigValidator } from "./config-registry-validator";
import {
  secretReferenceExtensionPoint,
} from "@checkstack/secrets-backend-api";
import {
  createTelemetrySecretReferenceContributor,
} from "./secret-usage-contributor";
import { satelliteHooks } from "@checkstack/satellite-common";
import {
  satelliteCapabilityExtensionPoint,
} from "@checkstack/satellite-backend-api";
import {
  telemetrySourceResource,
  telemetryCapabilities,
  pluginMetadata,
  telemetrySettingsPage,
  telemetrySourceFailingProblem,
  telemetrySourceHealthAlertType,
  telemetrySourceTarget,
} from "@checkstack/telemetry-common";
import { deferProblemKind, problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import { NotificationApi } from "@checkstack/notification-common";
import { AuthApi } from "@checkstack/auth-common";
import { createTelemetrySourceNotificationAccessResolver } from "./notification-access";
import type { InferClient } from "@checkstack/common";
import { countLabel, resolveText } from "@checkstack/common";
import {
  buildTelemetrySourceProblemDispatch,
  createTelemetrySourceProblemReporter,
} from "./problems";
import { eq, ilike, inArray } from "drizzle-orm";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import * as schema from "./schema";
import {
  telemetrySinkExtensionPoint,
  telemetrySourceExtensionPoint,
  telemetryDeriveTapExtensionPoint,
  telemetryPushTokenVerifierRef,
  telemetrySourceLifecycleRef,
  type PushTokenVerifier,
  type TelemetrySourceLifecycle,
} from "@checkstack/telemetry-backend-api";
import {
  createTelemetrySinkRegistry,
  createTelemetrySourceRegistry,
} from "./extension-points";
import { createDeriveTapPoint } from "./derive";
import { registerBuiltinDeriveSourceTypes } from "./derive-sources";
import { registerTelemetry} from "./setup";
import { backfillPromotedSourceGrants } from "./grant-backfill";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { buildTelemetryGuidance } from "./ai-guidance";
import { telemetryTourContribution } from "@checkstack/telemetry-common";

/**
 * Telemetry platform backend. Owns the signal-agnostic source/sink
 * abstraction: SINKS adapt normalized records into the stream-owning plugins'
 * pipelines; SOURCE TYPES are pluggable ways telemetry enters the platform
 * (pollers, webhooks); SOURCE INSTANCES are user-configured, team-scoped
 * resources routing a type's signals into bound streams.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    const sourceRegistration = env.registerResource({ resource: telemetrySourceResource });
    env.registerCapabilities(Object.values(telemetryCapabilities));

    // The plugin owns both registries; contributions are buffered behind the
    // extension points, so load order does not matter.
    const sinkRegistry = createTelemetrySinkRegistry();
    env.registerExtensionPoint({
      ref: telemetrySinkExtensionPoint,
      create: ({ plugin }) => ({
      register: (contribution) => sinkRegistry.register(contribution, plugin),
    }),
    });

    const sourceRegistry = createTelemetrySourceRegistry();
    env.registerExtensionPoint({
      ref: telemetrySourceExtensionPoint,
      create: ({ plugin }) => ({
      register: (def) => sourceRegistry.register(def, plugin),
    }),
    });

    // Built-in signal-to-signal DERIVE source types (log-to-metric,
    // log-to-trace) - platform-generic, so the platform registers them itself.
    registerBuiltinDeriveSourceTypes({
      point: {
        register: (def) => sourceRegistry.register(def, pluginMetadata),
      },
    });

    // The derive TAP point: sink-owning plugins connect their post-flush
    // batches here (buffered); setup() activates it with the dispatcher.
    const deriveTapPoint = createDeriveTapPoint();
    env.registerExtensionPoint({
      ref: telemetryDeriveTapExtensionPoint,
      create: ({ plugin }) => deriveTapPoint.forPlugin({ owner: plugin }),
    }
    );

    // The push-token verifier needs the db, which only exists in init(). Register
    // a bridge now (register phase, where registerService lives) that delegates
    // to the real verifier set once setup() runs - mirrors secrets-backend's
    // holder bridge. Consumers resolve the ref and call it at ingest time, long
    // after init() has filled the holder.
    let pushTokenVerifier: PushTokenVerifier | null = null;
    env.registerService({
      ref: telemetryPushTokenVerifierRef,
      impl: {
      lookupPushToken: (input) => {
        if (!pushTokenVerifier) {
          throw new Error(
            "telemetry: push-token verifier not initialized yet",
          );
        }
        return pushTokenVerifier.lookupPushToken(input);
      },
      recordPushSeen: async (sourceId) => {
        // Best-effort: silently no-op if a push somehow lands before init().
        await pushTokenVerifier?.recordPushSeen(sourceId);
      },
    },
    });

    // The source-lifecycle service (stream-deletion cascade) is the db-backed
    // service too, so it uses the same register-phase bridge as the verifier.
    let sourceLifecycle: TelemetrySourceLifecycle | null = null;
    env.registerService({
      ref: telemetrySourceLifecycleRef,
      impl: {
      handleStreamDeleted: async (input) => {
        if (!sourceLifecycle) {
          throw new Error(
            "telemetry: source lifecycle not initialized yet",
          );
        }
        await sourceLifecycle.handleStreamDeleted(input);
      },
    },
    });

    // ─── Problems: "Telemetry source failing" ─────────────────────────────
    // Every run path reports its health edges (see setup.ts `reportHealth`);
    // the problems platform owns the lifecycle and calls `notify` from its
    // outbox for the messages that are due (global source readers by default).
    let problemNotifications: InferClient<typeof NotificationApi> | undefined;
    const sourceProblems = deferProblemKind({ kind: telemetrySourceFailingProblem,
        notify: async (context) => {
          if (!problemNotifications) {
            throw new Error("Notification client not ready yet; the outbox retries");
          }
          await problemNotifications.notifyFollowers(
            buildTelemetrySourceProblemDispatch({ context }),
          );
        },
      });

    env.registerInit({
      schema,
      clients: { notification: NotificationApi, auth: AuthApi },
      deps: {
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        logger: coreServices.logger,
        signalService: coreServices.signalService,
        eventBus: coreServices.eventBus,
        queueManager: coreServices.queueManager,
        instanceRuntime: coreServices.instanceRuntime,
        advisoryLock: coreServices.advisoryLock,
        resourceResolverRegistry: hostServices.resourceResolverRegistry,
        secrets: coreServices.secrets,
      },
      init: async ({
        clients: { notification, auth: authClient },
        database,
        rpc,
        rpcClient,
        logger,
        signalService,
        eventBus,
        queueManager,
        instanceRuntime,
        resourceResolverRegistry,
        secrets,
      }) => {
        // Problem kinds are contributed from init (register() only declares).
        sourceProblems.registerOn({ extensionPoint: env.getExtensionPoint(problemKindExtensionPoint), logger });
        const { resolver: secretResolver, internal: internalSecrets } = secrets;
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(telemetryTourContribution);
        // How to set up a source well (discover -> pick streams -> test -> create).
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildTelemetryGuidance()) aiGuidance.register(section);

        // satellite-backend's capability registry (dependency inversion: telemetry,
        // a DOMAIN platform, CONTRIBUTES its pull handler; satellite-backend never
        // imports telemetry). The handle is captured here; the handler is registered
        // in init() once the db / service exist (registration is buffered behind the
        // point, so this is load-order safe). `notifyCapabilityConfigChanged` re-pushes
        // a satellite's pull config on source CRUD.
        const satelliteCapabilities = env.getExtensionPoint(
          satelliteCapabilityExtensionPoint,
        );

        const inheritance = resourceResolverRegistry.inheritance;
        // Settings > Organization > Telemetry (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { pages: [telemetrySettingsPage] },
        });
        // The runtime injects the plugin's schema-scoped db typed generically;
        // narrow it to this plugin's schema (established repo pattern).
        const db = database as SafeDatabase<typeof schema>;

        // Team grants on a source are stored as opaque `telemetry.source:<id>`
        // rows. The resolver lets the Teams admin UI render them by name AND
        // lets auth's orphan sweep tell which sources still exist.
        sourceRegistration.provide({ resolver: {
          resolve: async ({ ids }) => {
            if (ids.length === 0) return new Map();
            const rows = await db
              .select({ id: schema.telemetrySources.id, name: schema.telemetrySources.name })
              .from(schema.telemetrySources)
              .where(inArray(schema.telemetrySources.id, ids));
            return new Map(rows.map((row) => [row.id, { id: row.id, name: row.name }]));
          },
          search: async ({ query, limit }) => {
            const rows = await db
              .select({ id: schema.telemetrySources.id, name: schema.telemetrySources.name })
              .from(schema.telemetrySources)
              .where(ilike(schema.telemetrySources.name, containsPattern(query)))
              .limit(limit);
            return { items: rows };
          },
        } });

        // Report `${{ secrets.NAME }}` references to the secrets platform.
        env.getExtensionPoint(secretReferenceExtensionPoint).register(
          createTelemetrySecretReferenceContributor({ db }),
        );

        problemNotifications = notification;
        const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
        follows.registerTarget(telemetrySourceTarget);
        follows.registerAlertType(telemetrySourceHealthAlertType);
        // Sources are team-scoped: a person hears about a source they can read
        // (global rule or a grant), a team channel about one the team holds a
        // grant on (or inherits through a linked system).
        env.getExtensionPoint(notificationResourceAccessExtensionPoint).register(
          createTelemetrySourceNotificationAccessResolver({ authClient }),
        );

        // The AI dry run checks source configs against the source type schema.
        env.getExtensionPoint(configRegistryValidatorExtensionPoint).register(
          createTelemetryConfigValidator({
            sourceRegistry,
            sourceTypeOf: async (sourceId) => {
              const [row] = await db
                .select({ sourceTypeId: schema.telemetrySources.sourceTypeId })
                .from(schema.telemetrySources)
                .where(eq(schema.telemetrySources.id, sourceId))
                .limit(1);
              return row?.sourceTypeId;
            },
          }),
        );

        const telemetry = registerTelemetry({
          onSourceHealth: createTelemetrySourceProblemReporter({
            handle: sourceProblems,
            loadSource: async (sourceId) => {
              const [row] = await db
                .select({
                  id: schema.telemetrySources.id,
                  name: schema.telemetrySources.name,
                  sourceTypeId: schema.telemetrySources.sourceTypeId,
                  intervalSeconds: schema.telemetrySources.intervalSeconds,
                })
                .from(schema.telemetrySources)
                .where(eq(schema.telemetrySources.id, sourceId))
                .limit(1);
              if (!row) return null;
              const registered = sourceRegistry.get(row.sourceTypeId);
              return {
                ...row,
                sourceTypeName: registered ? resolveText(registered.label) : null,
              };
            },
          }),
          onSourceDeleted: async ({ sourceId }) => {
            await sourceProblems.deleteForSubject({ sourceId });
          },
          rpc,
          rpcClient,
          db,
          sourceRegistry,
          sinkRegistry,
          deriveTapPoint,
          secretResolver,
          internalSecrets,
          signalService,
          eventBus,
          queueManager,
          registerJob: env.registerJob,
          registerWorker: env.registerWorker,
          satelliteCapabilities,
          instanceRuntime,
          // Caller-scoped satellite-binding authorization re-enters the router
          // over the internal URL (same convention as metricstream's SAT-C gate).
          internalUrl: process.env.INTERNAL_URL || "http://localhost:3000",
          logger,
        });
        // Back the push-token verifier + source-lifecycle bridges registered in
        // register().
        pushTokenVerifier = telemetry.pushTokenVerifier;
        sourceLifecycle = telemetry.sourceLifecycle;
        // Stop taking telemetry in (syslog / watch listeners, derive + schedule
        // subscriptions) BEFORE the sinks' owners (logstream, metricstream,
        // tracestream) run their final flush, so nothing arrives after it.
        // `quiesce` runs ahead of every `flush` hook regardless of dependency
        // order. Idempotent: the cleanup handler may fire as well.
        const stopTelemetry = runOnce(() => telemetry.stop());
        env.registerShutdownHook({
          name: "stop-telemetry-intake",
          phase: "quiesce",
          timeoutMs: 5000,
          run: stopTelemetry,
        });
        env.registerCleanup({ name: "stop-telemetry", run: stopTelemetry });

        logger.debug(
          `Telemetry platform initialized (${countLabel({ count: sourceRegistry.list().length, singular: "source type" })}, ${countLabel({ count: sinkRegistry.list().length, singular: "sink" })} at init)`,
        );
        // afterPluginsReady converges pull schedules and runs the grant
        // backfill once every plugin's source types / sinks are registered.
        return { telemetry, inheritance };
      },

      // Once cross-plugin registration has settled: converge pull schedules and
      // start pod-local listeners (both idempotent; the recurring reconcile job
      // and the source-changed hook are the ongoing backstops).
      afterPluginsReady: async ({
        database,
        rpcClient,
        advisoryLock,
        secrets,
        logger,
        onHook,
        initResult,
      }) => {
        const { internal: internalSecrets } = secrets;
        const { telemetry, inheritance } = initResult;
        onHook({
          hook: satelliteHooks.satelliteRemoved,
          listener: ({ satelliteId }) => telemetry.satelliteRemoved({ satelliteId }),
          options: {
            mode: "work-queue",
            workerGroup: "satellite-cleanup",
            staleAfterSeconds: "never",
          },
        });
        // Every source type is registered now: secrets an older release stored
        // in the clear move into the secret store before the first run.
        await runUpgradeStep({
          name: "Moving the secrets of telemetry sources into the secret store",
          logger,
          run: () =>
            moveClearSourceSecrets({
              db: database as SafeDatabase<typeof schema>,
              sourceRegistry,
              internalSecrets,
              advisoryLock,
              logger,
            }),
        });
        await runUpgradeStep({
          name: "Marking the telemetry sources of deleted satellites",
          logger,
          run: () =>
            markSourcesOfMissingSatellites({
              db: database as SafeDatabase<typeof schema>,
              listSatelliteIds: async () => {
                const { satellites } = await rpcClient
                  .forPlugin(SatelliteApi)
                  .listSatellites();
                return satellites.map(({ id }) => id);
              },
              satelliteRemoved: (input) => telemetry.satelliteRemoved(input),
            }),
        });
        try {
          await telemetry.reconcileAll();
        } catch (error) {
          logger.warn(
            `telemetry: initial pull reconcile failed: ${String(error)}`,
          );
        }
        try {
          await telemetry.startListeners();
        } catch (error) {
          logger.warn(
            `telemetry: failed to start listeners: ${String(error)}`,
          );
        }
        // One-shot: backfill team grants for sources the platform promotions
        // migrated in WITHOUT grants (see grant-backfill.ts). Runs here so every
        // signal owner's sink (and its `streamResourceType`) is registered and
        // auth-backend is ready. Advisory-locked + marker-gated + fail-open.
        await runUpgradeStep({
          name: "Copying team access from streams to their telemetry sources",
          logger,
          run: () =>
            backfillPromotedSourceGrants({
            db: database as SafeDatabase<typeof schema>,
            sinkRegistry,
            rpcClient,
            internalSecrets,
            advisoryLock,
            logger,
            inheritance,
            }),
        });
      },
    });
  },
});
