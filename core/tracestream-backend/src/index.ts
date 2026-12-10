import {
  dashboardBuildingBlocksExtensionPoint,
  dashboardSnapshotExtensionPoint,
} from "@checkstack/dashboards-backend";
import {
  catalogHooks,
  CATALOG_SYSTEM_ENTITY_KIND,
} from "@checkstack/catalog-backend";
import { entityExtensionPoint } from "@checkstack/automation-backend";
import { catalogSystemResource } from "@checkstack/catalog-common";
import { clearDeletedEnvironment } from "./environment-cleanup";
import {
  createBackendPlugin,
  coreServices,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  tracestreamResource,
  tracestreamCapabilities,
  pluginMetadata,
  tracesDataSourceSpec,
  TRACESTREAM_IMPORTANT_EVENT,
  tracestreamSettingsSection,
} from "@checkstack/tracestream-common";
import { tracesSnapshotReader } from "./dashboard-snapshot-readers";
import { searchProviderExtensionPoint } from "@checkstack/command-backend";
import {
  telemetrySinkExtensionPoint,
  telemetrySourceExtensionPoint,
  telemetryPushTokenVerifierRef,
  telemetrySourceLifecycleRef,
} from "@checkstack/telemetry-backend";
import { satelliteCapabilityExtensionPoint } from "@checkstack/satellite-backend";
import * as schema from "./schema";
import {
  createTriageChangeNotifier,
  triageIssuesExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend";
import { createTracestreamTriageSource } from "./triage-source";
import { createStorage } from "./storage";
import { createImportantEventRecorder } from "./events/recorder";
import { registerMaintenance } from "./health/maintenance";
import { registerHealthIntegration } from "./health/setup";
import { registerIngest } from "./ingest/setup";
import { tracestreamPushSourceType } from "./ingest/push-source-type";
import { registerApi } from "./api/setup";
import { createTracestreamTelemetrySink } from "./telemetry-sink";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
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
    const streamRegistration = env.registerResource(tracestreamResource, {
      inherits: { parent: catalogSystemResource.type, kind: "configuration" },
    });
    env.registerCapabilities(Object.values(tracestreamCapabilities));
    // Bridges init() -> afterPluginsReady(): a deleted catalog system takes its
    // stream links with it (a stream must not keep inheriting through a system
    // that no longer exists). Set once the API is registered.
    let removeSystemLinks:
      | ((args: { systemId: string }) => Promise<number>)
      | null = null;
    env.registerInit({
      schema,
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
        healthCheckRegistry: coreServices.healthCheckRegistry,
        collectorRegistry: coreServices.collectorRegistry,
        pushTokenVerifier: telemetryPushTokenVerifierRef,
        // The platform source-lifecycle service: `deleteStream` calls
        // `handleStreamDeleted` so deleting a stream cascades to bound sources.
        sourceLifecycle: telemetrySourceLifecycleRef,
      },
      init: async ({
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
        healthCheckRegistry,
        collectorRegistry,
        pushTokenVerifier,
        sourceLifecycle,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).registerChapters(tracestreamTourContribution);
        // Describe this plugin's dashboard building blocks to AI agents.
        const dashboardBlocks = env.getExtensionPoint(dashboardBuildingBlocksExtensionPoint);
        dashboardBlocks.registerDataSource(tracesDataSourceSpec);
        // ... and let a dashboard wall link show it. SUMMARY ONLY (rates, error
        // ratios, latency, top operations): no trace id or span attribute reaches
        // a wall screen.
        env
          .getExtensionPoint(dashboardSnapshotExtensionPoint)
          .registerSnapshotReader(tracesSnapshotReader);

        // The traces SINK for the telemetry platform (registration is buffered
        // behind the extension point, so load order does not matter).
        const telemetrySink = env.getExtensionPoint(telemetrySinkExtensionPoint);

        // Contribute the PUSH source type: a `tracestream.push` instance is a
        // platform-minted bearer token bound to a traces stream, and the OTLP /
        // native ingest endpoints (served in init) verify presented tokens through
        // the platform's push-token verifier. Buffered, so load order is irrelevant.
        env
          .getExtensionPoint(telemetrySourceExtensionPoint)
          .registerSourceType(tracestreamPushSourceType);

        // Settings > Organization > Telemetry (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).registerSearchProvider({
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
        const recorder = createImportantEventRecorder({
          store: storage.importantEvents,
          signalService: recorderSignals,
          logger,
        });
        // Contribute streams with a recent signal-worthy event to triage
        // (Home + the AI `system.issues` tool), gated per stream id.
        env.getExtensionPoint(triageIssuesExtensionPoint).contribute(
          createTracestreamTriageSource({ db, notifier: triageNotifier }),
        );

        // Health integration (strategy + collectors + fast-path) BEFORE ingest,
        // so the pipeline receives the fast-path hook to invoke post-commit.
        const health = registerHealthIntegration({
          storage,
          queueManager,
          cacheManager,
          logger,
          healthCheckRegistry,
          collectorRegistry,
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
        env.registerCleanup(ingest.stop);

        // Contribute the "tracestream" satellite telemetry handler so spans a
        // satellite forwards over the WS channel reach the same auth + pipeline
        // as the HTTP endpoints. satellite-backend owns the contract; we supply
        // the implementation (dependency inversion - see dependencies.md).
        env
          .getExtensionPoint(satelliteCapabilityExtensionPoint)
          .registerCapability(ingest.satelliteCapabilityHandler);

        telemetrySink.registerSink(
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

        ({ removeSystemLinks } = registerApi({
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
        }));

        const maintenance = registerMaintenance({
          queueManager,
          storage,
          recorder,
          logger,
        });
        env.registerCleanup(async () => {
          await maintenance.stop();
        });

        logger.debug("✅ Tracestream backend init complete.");
      },

      afterPluginsReady: async ({ database, logger, onHook }) => {
        const { onEntityChanged } = env.getExtensionPoint(entityExtensionPoint);

        const db = database as SafeDatabase<typeof schema>;
        // A deleted system takes its stream links with it. Work-queue delivery:
        // exactly one pod cleans per event.
        onEntityChanged({
          kind: CATALOG_SYSTEM_ENTITY_KIND,
          handler: async (change) => {
            if (change.next !== null) return; // tombstones only
            const removed = await removeSystemLinks?.({ systemId: change.id });
            if (removed) {
              logger.debug(
                `tracestream: removed ${removed} stream link(s) of deleted system ${change.id}`,
              );
            }
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "tracestream-system-cleanup",
          },
        });
        // A deleted catalog environment must not linger on streams as a
        // dangling id. Work-queue mode: exactly one pod clears per event.
        onHook(
          catalogHooks.environmentDeleted,
          async ({ environmentId }) => {
            const cleared = await clearDeletedEnvironment({ db, environmentId });
            if (cleared > 0) {
              logger.info(
                `tracestream: cleared deleted environment ${environmentId} from ${cleared} stream(s)`,
              );
            }
          },
          { mode: "work-queue", workerGroup: "tracestream-environment-cleanup" },
        );
      },
    });
  },
});
