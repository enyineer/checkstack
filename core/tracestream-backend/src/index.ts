import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";
import {
  dashboardBlockExtensionPoint,
} from "@checkstack/dashboards-backend-api";
import {
  CATALOG_SYSTEM_ENTITY_KIND,
} from "@checkstack/catalog-backend-api";
import { entityExtensionPoint } from "@checkstack/automation-backend-api";
import {
  catalogSystemResource,
} from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import {
  buildTraceSpikeDispatch,
  linkedSystemIds,
  loadTraceStream,
  traceSpikeProblemReport,
  withSpikeProblems,
} from "./problems";
import { clearDeletedEnvironment } from "./environment-cleanup";
import {
  createResourceDeletedListener,
  createSystemDeletedHandler,
} from "./resource-deleted-listener";
import {
  coreHooks,
  createBackendPlugin,
  coreServices,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import {
  tracestreamResource,
  tracestreamCapabilities,
  pluginMetadata,
  tracesDataSourceSpec,
  TRACESTREAM_IMPORTANT_EVENT,
  tracestreamSettingsSection,
  traceErrorSpikeProblem,
  tracestreamAlertType,
} from "@checkstack/tracestream-common";
import { tracesSnapshotReader } from "./dashboard-snapshot-readers";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import {
  telemetrySinkExtensionPoint,
  telemetrySourceExtensionPoint,
  telemetryPushTokenVerifierRef,
  telemetrySourceLifecycleRef,
} from "@checkstack/telemetry-backend-api";
import { satelliteCapabilityExtensionPoint } from "@checkstack/satellite-backend-api";
import * as schema from "./schema";
import {
  createTriageChangeNotifier,
  triageIssueSourceExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend-api";
import { createTracestreamTriageSource } from "./triage-source";
import { createStorage } from "./storage";
import { createImportantEventRecorder } from "./events/recorder";
import { createMaintenanceJobs } from "./health/maintenance";
import { registerHealthIntegration } from "./health/setup";
import { registerIngest } from "./ingest/setup";
import { tracestreamPushSourceType } from "./ingest/push-source-type";
import { registerApi } from "./api/setup";
import { createTracestreamTelemetrySink } from "./telemetry-sink";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import { buildTracestreamGuidance } from "./ai-guidance";
import { tracestreamTourContribution } from "@checkstack/tracestream-common";

/**
 * Trace stream backend plugin. Thin orchestration (mirrors metricstream): it
 * builds the shared storage ports and the important-event recorder, then hands
 * each area its setup function - ingest, API and maintenance. Ingest and API are
 * COMPILING STUBS the later waves (tasks #21 / #22) fill IN PLACE; each is
 * handed the full dependency set here so those waves never edit this file.
 *
 * Maintenance (tail-sampling decision + rollup + sweep + cleanup) starts in
 * init: unlike metricstream it does NO cross-plugin RPC, so it does not need to
 * wait for `afterPluginsReady`.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Team access inheritance: a stream follows the system(s) it is linked to.
    // Configuration kind: a role on ANY linked system reads it; changing it (and
    // its links) needs the Editor role on EVERY linked system; a stream linked
    // only to private systems is hidden from global readers without a team role.
    const streamRegistration = env.registerResource({
      resource: tracestreamResource,
      inherits: { parent: catalogSystemResource, kind: "configuration" },
    });
    env.registerCapabilities(Object.values(tracestreamCapabilities));

    env.registerInit({
      schema,
      clients: { notification: NotificationApi },
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        auth: coreServices.auth,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
        queueManager: coreServices.queueManager,
        rpcClient: coreServices.rpcClient,
        eventBus: coreServices.eventBus,
        instanceRuntime: coreServices.instanceRuntime,
        pushTokenVerifier: telemetryPushTokenVerifierRef,
        // The platform source-lifecycle service: `deleteStream` calls
        // `handleStreamDeleted` so deleting a stream cascades to bound sources.
        sourceLifecycle: telemetrySourceLifecycleRef,
      },
      init: async ({
        clients: { notification: notificationClient },
        database,
        rpc,
        logger,
        auth,
        signalService,
        cacheManager,
        queueManager,
        rpcClient,
        eventBus,
        instanceRuntime,
        pushTokenVerifier,
        sourceLifecycle,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(tracestreamTourContribution);
        // How to set up, investigate and alert on trace streams.
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildTracestreamGuidance()) aiGuidance.register(section);
        // Describe this plugin's dashboard building blocks to AI agents.
        // ... with its wall-screen snapshot reader. SUMMARY ONLY (rates, error
        // ratios, latency, top operations): no trace id or span attribute reaches
        // a wall screen.
        env.getExtensionPoint(dashboardBlockExtensionPoint).register({
          kind: "dataSource",
          ...tracesDataSourceSpec,
          snapshot: tracesSnapshotReader,
        });

        // The traces SINK for the telemetry platform (registration is buffered
        // behind the extension point, so load order does not matter).
        const telemetrySink = env.getExtensionPoint(telemetrySinkExtensionPoint);

        // Contribute the PUSH source type: a `tracestream.push` instance is a
        // platform-minted bearer token bound to a traces stream, and the OTLP /
        // native ingest endpoints (served in init) verify presented tokens through
        // the platform's push-token verifier. Buffered, so load order is irrelevant.
        env
          .getExtensionPoint(telemetrySourceExtensionPoint)
          .register(tracestreamPushSourceType);

        // Settings > Organization > Telemetry (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { sections: [tracestreamSettingsSection] },
        });
        // The runtime injects the plugin's schema-scoped db typed as
        // `SafeDatabase<Record<string, unknown>>`; narrow it to this plugin's
        // schema (established repo pattern).
        const db = database as SafeDatabase<typeof schema>;

        const storage = createStorage({ db });
        // Every recorded important event (spike, ...) also tells triage its
        // tracestream issues may have changed (it evicts its shared-cache entry).
        const triageNotifier = createTriageChangeNotifier();
        const recorderSignals = withTriageNotify({
          signalService,
          signals: [TRACESTREAM_IMPORTANT_EVENT],
          notifier: triageNotifier,
        });
        // Problems: "Trace error spike". Every recorded error spike reports `bad`;
        // the problem closes after 15 min without one (`clear: "quiet"`). Its
        // messages go to followers of the systems the stream is linked to.
        // Registered in init (contributions are not allowed from register()).
        const spikeProblems = env
          .getExtensionPoint(problemKindExtensionPoint)
          .register({ kind: traceErrorSpikeProblem,
            notify: async (context) => {
              const dispatch = buildTraceSpikeDispatch({
                context,
                systemIds: await linkedSystemIds({ db, streamId: context.problem.key.streamId }),
              });
              if (dispatch) await notificationClient.notifyFollowers(dispatch);
            },
          });
        env
          .getExtensionPoint(notificationFollowExtensionPoint)
          .registerAlertType(tracestreamAlertType);
        const recorder = withSpikeProblems({
          recorder: createImportantEventRecorder({
            store: storage.importantEvents,
            signalService: recorderSignals,
            logger,
          }),
          onSpike: async (event) => {
            try {
              const stream = await loadTraceStream({ db, streamId: event.streamId });
              const systemIds = stream
                ? await linkedSystemIds({ db, streamId: event.streamId })
                : [];
              const report = stream ? traceSpikeProblemReport({ event, stream, systemIds }) : null;
              if (report) await spikeProblems.report(report);
            } catch (error) {
              logger.warn(
                `tracestream: failed to report the error-spike problem of ${event.streamId}: ${String(error)}`,
              );
            }
          },
        });
        // Contribute streams with a recent signal-worthy event to triage
        // (Home + the AI `system.issues` tool), gated per stream id.
        env.getExtensionPoint(triageIssueSourceExtensionPoint).register(
          createTracestreamTriageSource({ db, notifier: triageNotifier }),
        );

        // Health integration (strategy + collectors + fast-path) BEFORE ingest,
        // so the pipeline receives the fast-path hook to invoke post-commit.
        const health = registerHealthIntegration({
          storage,
          queueManager,
          cacheManager,
          logger,
          strategies: env.getExtensionPoint(healthCheckStrategyExtensionPoint),
          collectors: env.getExtensionPoint(healthCheckCollectorExtensionPoint),
          rpcClient,
        });

        const ingest = registerIngest({
          db,
          storage,
          recorder,
          rpc,
          cacheManager,
          signalService,
          queueManager,
          eventBus,
          instanceRuntime,
          verifier: pushTokenVerifier,
          logger,
          onIngestFlush: health.onIngestFlush,
        });
        // Final flush + timer teardown: on a graceful process shutdown (the hook,
        // with its own time budget, after telemetry stopped feeding the sinks)
        // AND when the plugin is removed (the cleanup). stop() is idempotent.
        // Only THIS pod's buffered spans are written.
        env.registerShutdownHook({
          name: "flush-trace-ingest",
          run: () => ingest.stop(),
        });
        env.registerCleanup({ name: "flush-trace-ingest", run: ingest.stop });

        // Contribute the "tracestream" satellite telemetry handler so spans a
        // satellite forwards over the WS channel reach the same auth + pipeline
        // as the HTTP endpoints. satellite-backend owns the contract; we supply
        // the implementation (dependency inversion - see dependencies.md).
        env
          .getExtensionPoint(satelliteCapabilityExtensionPoint)
          .register(ingest.satelliteCapabilityHandler);

        telemetrySink.register(
          createTracestreamTelemetrySink({
            resolveStream: async (id) => {
              const stream = await storage.streams.get({ id });
              return stream ? { id: stream.id, name: stream.name } : null;
            },
            // Batched name resolution for the Sources page (streams are few;
            // one picker query beats N point lookups).
            resolveStreams: async (streamIds) => {
              const all = await storage.streams.listForPicker();
              const byId = new Map(all.map((s) => [s.id, s]));
              return Object.fromEntries(
                streamIds.map((id) => [id, byId.get(id) ?? null]),
              );
            },
            listStreams: () => storage.streams.listForPicker(),
            pipeline: ingest.pipeline,
            configResolver: ingest.configResolver,
            auth,
            logger,
          }),
        );

        const { removeSystemLinks } = registerApi({
          db,
          storage,
          rpc,
          rpcClient,
          sourceLifecycle,
          signalService,
          registration: streamRegistration,
          eventBus,
          logger,
          internalUrl: process.env.INTERNAL_URL || "http://localhost:3000",
          onStreamDeleted: async ({ streamId }) => {
            await spikeProblems.deleteForSubject({ streamId });
          },
        });

        for (const job of createMaintenanceJobs({ storage, recorder })) {
          env.registerJob(job);
        }

        logger.debug("✅ Tracestream backend init complete.");
        return { removeSystemLinks };
      },

      afterPluginsReady: async ({ database, logger, onHook, emitHook, initResult }) => {
        const { removeSystemLinks } = initResult;
        const { onEntityChanged } = env.getExtensionPoint(entityExtensionPoint);

        const db = database as SafeDatabase<typeof schema>;
        const onSystemDeleted = createSystemDeletedHandler({
          removeSystemLinks: ({ systemId }) =>
            removeSystemLinks({ systemId, emitHook }),
          logger,
        });
        // A deleted system takes its stream links with it. Work-queue delivery:
        // exactly one pod cleans per event.
        onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstones only
            await onSystemDeleted({ systemId: change.id });
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "tracestream-system-cleanup",
            staleAfterSeconds: "never",
          },
        });
        // A deleted catalog environment must not linger on streams as a
        // dangling id. Work-queue mode: exactly one pod clears per event.
        onHook({
          hook: coreHooks.resourceDeleted,
          listener: createResourceDeletedListener({
            clearEnvironment: ({ environmentId }) =>
              clearDeletedEnvironment({ db, environmentId, emitHook }),
            logger,
          }),
          options: {
            mode: "work-queue",
            workerGroup: "tracestream-environment-cleanup",
            staleAfterSeconds: "never",
          },
        });
      },
    });
  },
});
