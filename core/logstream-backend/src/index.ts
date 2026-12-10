import {
  dashboardBuildingBlocksExtensionPoint,
  dashboardSnapshotExtensionPoint,
} from "@checkstack/dashboards-backend";
import {
  catalogHooks,
  CATALOG_SYSTEM_ENTITY_KIND,
} from "@checkstack/catalog-backend";
import { entityExtensionPoint } from "@checkstack/automation-backend";
import { clearDeletedEnvironment } from "./environment-cleanup";
import {
  createBackendPlugin,
  coreServices,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { satelliteCapabilityExtensionPoint } from "@checkstack/satellite-backend";
import {
  telemetrySinkExtensionPoint,
  telemetrySourceExtensionPoint,
  telemetryDeriveTapExtensionPoint,
  telemetryPushTokenVerifierRef,
  telemetrySourceLifecycleRef,
} from "@checkstack/telemetry-backend";
import {
  aiGuidanceExtensionPoint,
  aiToolExtensionPoint,
} from "@checkstack/ai-backend";
import {
  pluginMetadata,
  logstreamResource,
  logstreamCapabilities,
  logsDataSourceSpec,
  LOGSTREAM_IMPORTANT_EVENT,
  logstreamSettingsSection,
} from "@checkstack/logstream-common";
import { registerSearchProvider } from "@checkstack/command-backend";
import { logsSnapshotReader } from "./dashboard-snapshot-readers";
import { createSetPatternMutedTool } from "./ai/set-pattern-muted-tool";
import { buildLogstreamGuidance } from "./ai/guidance";
import { eq, inArray } from "drizzle-orm";
import * as schema from "./schema";
import {
  createTriageChangeNotifier,
  triageIssuesExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend";
import { createLogstreamTriageSource } from "./triage-source";
import { createStorage } from "./storage";
import { createLogstreamTelemetrySink } from "./telemetry-sink";
import { createImportantEventRecorder } from "./events/recorder";
import { createDrainEngine } from "./drain/engine";
import { registerHealthIntegration } from "./health/setup";
import { registerIngestEndpoints } from "./ingest/setup";
import { syslogSourceType } from "./ingest/syslog/source-type";
import { pushSourceType } from "./ingest/push/source-type";
import { createLogDeriveTap } from "./ingest/derive-tap";
import { getIngestCounters } from "./ingest";
import { registerApi } from "./api/setup";
import { catalogSystemResource } from "@checkstack/catalog-common";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend";
import { logstreamTourContribution } from "@checkstack/logstream-common";

/**
 * Log stream backend plugin. Thin orchestration: it builds the shared storage,
 * recorder and Drain engine, then hands each area its setup function (ingest /
 * health / api). Those setup functions are the seams the Wave-2 agents
 * implement; Phase 1 ships them as compiling no-ops.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Welcome-tour chapters (shown in the UI and listed by the assistant).
    env.getExtensionPoint(tourChapterExtensionPoint).registerChapters(logstreamTourContribution);
    // Describe this plugin's dashboard building blocks to AI agents.
    const dashboardBlocks = env.getExtensionPoint(dashboardBuildingBlocksExtensionPoint);
    dashboardBlocks.registerDataSource(logsDataSourceSpec, pluginMetadata);
    // ... and let a dashboard wall link show it. SUMMARY ONLY (counts by
    // severity / pattern rank): no log line or attribute reaches a wall screen.
    env
      .getExtensionPoint(dashboardSnapshotExtensionPoint)
      .registerSnapshotReader(logsSnapshotReader, pluginMetadata);

    // How to alert on a log message - including one that has not occurred
    // yet (author the pattern up front, then watch it). Buffered, so load
    // order does not matter.
    const aiGuidanceExt = env.getExtensionPoint(aiGuidanceExtensionPoint);
    for (const section of buildLogstreamGuidance()) {
      aiGuidanceExt.contribute(section, pluginMetadata);
    }

    // Team access inheritance: a stream follows the system(s) it is linked to.
    // Configuration kind: a role on ANY linked system reads it; changing it needs
    // the Editor role on EVERY linked system.
    const logstreamRegistration = env.registerResource(logstreamResource, {
      inherits: { parent: catalogSystemResource.type, kind: "configuration" },
    });
    env.registerCapabilities(Object.values(logstreamCapabilities));

    // Contribute the SYSLOG listener source type to the telemetry platform
    // (the first listener registrant): instances carry port/TLS config and a
    // stream BINDING - no env vars, no in-message tokens. Buffered, so load
    // order does not matter.
    env
      .getExtensionPoint(telemetrySourceExtensionPoint)
      .registerSourceType(syslogSourceType, pluginMetadata);

    // Contribute the PUSH source type: shippers authenticate to the OTLP/native
    // ingest endpoints with a per-instance bearer token the PLATFORM mints. This
    // replaces logstream's former `log_stream_tokens` table - telemetry
    // migration 0002 promoted every non-revoked token to a `logstream.push`
    // instance. The verify path is wired in `registerIngestEndpoints` via the
    // push-token verifier.
    env
      .getExtensionPoint(telemetrySourceExtensionPoint)
      .registerSourceType(pushSourceType, pluginMetadata);

    // Connect the logs DERIVE TAP: the platform hands back the dispatch fn
    // once its derive dispatcher exists; the pipeline (built in init) calls
    // the tap post-commit with each flushed batch so log-to-metric /
    // log-to-trace sources can consume it. One holder shared by both phases.
    const deriveTap = createLogDeriveTap();
    env.getExtensionPoint(telemetryDeriveTapExtensionPoint).connectTap(
      { signal: "logs", onReady: (dispatch) => deriveTap.connect(dispatch) },
      pluginMetadata,
    );

    // Bridges init() -> afterPluginsReady(): maintenance scheduling must wait
    // until every plugin's router is registered, because the retention pass
    // resolves healthcheck-referenced patterns over cross-plugin RPC (an
    // overdue job firing mid-boot would 404 and skip its sweep). Repo
    // precedent: notification-backend's module-scoped holder.
    let startMaintenance: (() => Promise<void>) | null = null;

    // Bridges init() -> afterPluginsReady(): a deleted catalog system takes its
    // stream links with it (a stream must not keep inheriting through a system
    // that no longer exists). Set once the API is registered.
    let removeSystemLinks:
      | ((args: { systemId: string }) => Promise<number>)
      | null = null;
    const { onEntityChanged } = env.getExtensionPoint(entityExtensionPoint);

    env.registerInit({
      schema,
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
        queueManager: coreServices.queueManager,
        rpcClient: coreServices.rpcClient,
        eventBus: coreServices.eventBus,
        auth: coreServices.auth,
        healthCheckRegistry: coreServices.healthCheckRegistry,
        collectorRegistry: coreServices.collectorRegistry,
        instanceRuntime: coreServices.instanceRuntime,
        // The platform push-token verifier: drives the ingest authenticator's
        // token lookup over the `logstream.push` source type.
        pushTokenVerifier: telemetryPushTokenVerifierRef,
        // The platform source-lifecycle service: `deleteStream` calls
        // `handleStreamDeleted` so deleting a stream cascades to bound sources.
        sourceLifecycle: telemetrySourceLifecycleRef,
      },
      init: async ({
        database,
        rpc,
        logger,
        signalService,
        cacheManager,
        queueManager,
        rpcClient,
        eventBus,
        auth,
        healthCheckRegistry,
        collectorRegistry,
        instanceRuntime,
        pushTokenVerifier,
        sourceLifecycle,
      }) => {
        // Settings > Organization > Telemetry (palette, findSettings).
        registerSearchProvider({
          pluginMetadata,
          settings: { sections: [logstreamSettingsSection] },
        });
        // The runtime injects the plugin's schema-scoped db typed as
        // `SafeDatabase<Record<string, unknown>>`; narrow it to this plugin's
        // schema. Established repo pattern (see e.g. announcement-backend).
        const db = database as SafeDatabase<typeof schema>;

        const storage = createStorage({ db });
        // Every recorded important event (spike, ...) also tells triage its
        // logstream issues may have changed (it evicts its shared-cache entry).
        const triageNotifier = createTriageChangeNotifier();
        const recorderSignals = withTriageNotify({
          signalService,
          signals: [LOGSTREAM_IMPORTANT_EVENT],
          notifier: triageNotifier,
        });
        const recorder = createImportantEventRecorder({
          db,
          signalService: recorderSignals,
          logger,
        });
        // Contribute streams with a recent signal-worthy event to triage
        // (Home + the AI `system.issues` tool), gated per stream id.
        env.getExtensionPoint(triageIssuesExtensionPoint).contribute(
          createLogstreamTriageSource({ db, notifier: triageNotifier }),
          pluginMetadata,
        );
        const drain = createDrainEngine({
          storage,
          cacheManager,
          instanceRuntime,
          logger,
        });

        const health = registerHealthIntegration({
          rpc,
          db,
          storage,
          recorder,
          queueManager,
          rpcClient,
          cacheManager,
          signalService,
          logger,
          instanceRuntime,
          healthCheckRegistry,
          collectorRegistry,
        });

        const ingest = registerIngestEndpoints({
          rpc,
          db,
          storage,
          drain,
          recorder,
          cacheManager,
          signalService,
          logger,
          eventBus,
          verifier: pushTokenVerifier,
          onIngestFlush: health.onIngestFlush,
          onDeriveFlush: deriveTap.onDeriveFlush,
          // Healthcheck-referenced pattern ids feed the Drain protected set so
          // a pattern a check asserts on is never evicted/re-mined under a
          // fresh id (and retention never deletes it).
          getReferencedPatternIds: health.getReferencedPatternIds,
        });
        // Final flush + listener teardown so the last buffered lines are not
        // dropped: on a graceful process shutdown (the hook, with its own time
        // budget, after telemetry stopped feeding the sinks) AND when the
        // plugin is removed (the cleanup). stop() is idempotent. Only THIS
        // pod's buffer is written; other pods flush their own on their own
        // shutdown.
        env.registerShutdownHook({
          name: "flush-log-ingest",
          run: () => ingest.stop(),
        });
        env.registerCleanup(ingest.stop);

        // Contribute the "logstream" satellite telemetry handler so logs a
        // satellite forwards over the WS channel reach the same auth + pipeline
        // as the HTTP endpoints. satellite-backend owns the contract; we supply
        // the implementation (dependency inversion - see dependencies.md).
        env
          .getExtensionPoint(satelliteCapabilityExtensionPoint)
          .registerCapability(ingest.satelliteCapabilityHandler, pluginMetadata);

        // Contribute the telemetry "logs" sink: telemetry sources route their
        // normalized records through the SAME pipeline + stream config the push
        // endpoints use, so banding, rate limits, buffering and sampling apply
        // identically. Existence + display name resolve straight off the streams
        // table (the push path relies on the source token instead; there is no
        // shared "get stream by id" helper to reuse).
        env.getExtensionPoint(telemetrySinkExtensionPoint).registerSink(
          createLogstreamTelemetrySink({
            resolveStream: async (streamId) => {
              const [row] = await db
                .select({
                  id: schema.logStreams.id,
                  name: schema.logStreams.name,
                })
                .from(schema.logStreams)
                .where(eq(schema.logStreams.id, streamId))
                .limit(1);
              return row ?? null;
            },
            // Batched resolver for source LIST read paths: one set-based select
            // over the bound ids, keyed by id (unknown ids map to null).
            resolveStreams: async (streamIds) => {
              const resolved: Record<
                string,
                { id: string; name: string } | null
              > = {};
              for (const id of streamIds) resolved[id] = null;
              if (streamIds.length === 0) return resolved;
              const rows = await db
                .select({
                  id: schema.logStreams.id,
                  name: schema.logStreams.name,
                })
                .from(schema.logStreams)
                .where(inArray(schema.logStreams.id, streamIds));
              for (const row of rows) resolved[row.id] = row;
              return resolved;
            },
            // List all streams (id + name) for the telemetry binding picker; the
            // sink filters them to the caller's manageable subset.
            listStreams: async () =>
              db
                .select({
                  id: schema.logStreams.id,
                  name: schema.logStreams.name,
                })
                .from(schema.logStreams),
            pipeline: ingest.pipeline,
            configResolver: ingest.configResolver,
            auth,
            logger,
          }),
          pluginMetadata,
        );

        ({ removeSystemLinks } = registerApi({
          rpc,
          db,
          storage,
          signalService,
          logger,
          registration: logstreamRegistration,
          ingestCounters: getIngestCounters,
          rpcClient,
          sourceLifecycle,
          eventBus,
          internalUrl: process.env.INTERNAL_URL || "http://localhost:3000",
        }));

        // Mute / unmute a pattern for alerting (propose/apply, `mutate`).
        // Hand-authored (not a projection) so the model passes a relative
        // `muteForHours` instead of an absolute timestamp.
        env
          .getExtensionPoint(aiToolExtensionPoint)
          .registerTool(createSetPatternMutedTool(), pluginMetadata);

        startMaintenance = health.startMaintenance;

        logger.debug("✅ Logstream backend init complete.");
      },

      afterPluginsReady: async ({ database, logger, onHook }) => {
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
                `logstream: removed ${removed} stream link(s) of deleted system ${change.id}`,
              );
            }
          },
          delivery: {
            mode: "work-queue",
            workerGroup: "logstream-system-cleanup",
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
                `logstream: cleared deleted environment ${environmentId} from ${cleared} stream(s)`,
              );
            }
          },
          { mode: "work-queue", workerGroup: "logstream-environment-cleanup" },
        );
        // Phase 3: every plugin's router is now registered, so the retention
        // pass's cross-plugin reference resolution cannot 404.
        await startMaintenance?.();
      },
    });
  },
});
