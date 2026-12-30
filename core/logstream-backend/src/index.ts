import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";
import {
  dashboardBlockExtensionPoint,
} from "@checkstack/dashboards-backend-api";
import {
  onCatalogResourceDeleted,
} from "@checkstack/catalog-backend-api";
import { clearDeletedEnvironment } from "./environment-cleanup";
import {
  createResourceDeletedListener,
  createSystemDeletedHandler,
} from "./resource-deleted-listener";
import {
  coreHooks,
  runUpgradeStep,
  createBackendPlugin,
  coreServices,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { satelliteCapabilityExtensionPoint } from "@checkstack/satellite-backend-api";
import {
  telemetrySinkExtensionPoint,
  telemetrySourceExtensionPoint,
  telemetryDeriveTapExtensionPoint,
  telemetryPushTokenVerifierRef,
  telemetrySourceLifecycleRef,
} from "@checkstack/telemetry-backend-api";
import { aiGuidanceExtensionPoint, aiToolExtensionPoint } from "@checkstack/ai-backend-api";
import {
  pluginMetadata,
  logstreamResource,
  logstreamCapabilities,
  logsDataSourceSpec,
  LOGSTREAM_IMPORTANT_EVENT,
  logstreamSettingsSection,
  logErrorSpikeProblem,
  logstreamAlertType,
} from "@checkstack/logstream-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { logsSnapshotReader } from "./dashboard-snapshot-readers";
import { createSetPatternMutedTool } from "./ai/set-pattern-muted-tool";
import { buildLogstreamGuidance } from "./ai/guidance";
import { eq, inArray } from "drizzle-orm";
import { redactStoredSamples } from "./upgrade/redact-stored-samples";
import { deleteOrphanedStreamData } from "./storage/ownership";
import * as schema from "./schema";
import {
  createTriageChangeNotifier,
  triageIssueSourceExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend-api";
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
import {
  catalogResourceTypes,
  catalogSystemResource,
} from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import {
  buildLogSpikeDispatch,
  logSpikeProblemReport,
  withSpikeProblems,
} from "./problems";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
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
    // Team access inheritance: a stream follows the system(s) it is linked to.
    // Configuration kind: a role on ANY linked system reads it; changing it needs
    // the Editor role on EVERY linked system.
    const logstreamRegistration = env.registerResource({
      resource: logstreamResource,
      inherits: { parent: catalogSystemResource, kind: "configuration" },
    });
    env.registerCapabilities(Object.values(logstreamCapabilities));
    // Connect the logs DERIVE TAP: the platform hands back the dispatch fn
    // once its derive dispatcher exists; the pipeline (built in init) calls
    // the tap post-commit with each flushed batch so log-to-metric /
    // log-to-trace sources can consume it. One holder shared by both phases.
    const deriveTap = createLogDeriveTap();

    env.registerInit({
      schema,
      clients: { notification: NotificationApi },
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
        queueManager: coreServices.queueManager,
        rpcClient: coreServices.rpcClient,
        eventBus: coreServices.eventBus,
        auth: coreServices.auth,
        instanceRuntime: coreServices.instanceRuntime,
        // The platform push-token verifier: drives the ingest authenticator's
        // token lookup over the `logstream.push` source type.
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
        signalService,
        cacheManager,
        queueManager,
        rpcClient,
        eventBus,
        auth,
        instanceRuntime,
        pushTokenVerifier,
        sourceLifecycle,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(logstreamTourContribution);
        // Describe this plugin's dashboard building blocks to AI agents.
        // ... with its wall-screen snapshot reader. SUMMARY ONLY (counts by
        // severity / pattern rank): no log line or attribute reaches a wall screen.
        env.getExtensionPoint(dashboardBlockExtensionPoint).register({
          kind: "dataSource",
          ...logsDataSourceSpec,
          snapshot: logsSnapshotReader,
        });

        // How to alert on a log message - including one that has not occurred
        // yet (author the pattern up front, then watch it). Buffered, so load
        // order does not matter.
        const aiGuidanceExt = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildLogstreamGuidance()) {
          aiGuidanceExt.register(section);
        }

        // Contribute the SYSLOG listener source type to the telemetry platform
        // (the first listener registrant): instances carry port/TLS config and a
        // stream BINDING - no env vars, no in-message tokens. Buffered, so load
        // order does not matter.
        env
          .getExtensionPoint(telemetrySourceExtensionPoint)
          .register(syslogSourceType);

        // Contribute the PUSH source type: shippers authenticate to the OTLP/native
        // ingest endpoints with a per-instance bearer token the PLATFORM mints. This
        // replaces logstream's former `log_stream_tokens` table - telemetry
        // migration 0002 promoted every non-revoked token to a `logstream.push`
        // instance. The verify path is wired in `registerIngestEndpoints` via the
        // push-token verifier.
        env
          .getExtensionPoint(telemetrySourceExtensionPoint)
          .register(pushSourceType);
        env.getExtensionPoint(telemetryDeriveTapExtensionPoint).register(
          { signal: "logs", onReady: (dispatch) => deriveTap.connect(dispatch) },
        );

        // Settings > Organization > Telemetry (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).register({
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
        // Problems: "Log error spike". Every recorded spike reports `bad`; the
        // problem closes after 15 min without one (`clear: "quiet"`). Its
        // messages go to followers of the systems the stream is linked to.
        // Registered in init (contributions are not allowed from register()).
        const spikeProblems = env
          .getExtensionPoint(problemKindExtensionPoint)
          .register({ kind: logErrorSpikeProblem,
            notify: async (context) => {
              const links = await db
                .select({ systemId: schema.logStreamSystemLinks.systemId })
                .from(schema.logStreamSystemLinks)
                .where(eq(schema.logStreamSystemLinks.streamId, context.problem.key.streamId));
              const dispatch = buildLogSpikeDispatch({
                context,
                systemIds: links.map((link) => link.systemId),
              });
              if (dispatch) await notificationClient.notifyFollowers(dispatch);
            },
          });
        env
          .getExtensionPoint(notificationFollowExtensionPoint)
          .registerAlertType(logstreamAlertType);
        const recorder = withSpikeProblems({
          recorder: createImportantEventRecorder({
            db,
            signalService: recorderSignals,
            logger,
          }),
          onSpike: async (event) => {
            try {
              const [stream] = await db
                .select({
                  name: schema.logStreams.name,
                  environmentId: schema.logStreams.environmentId,
                })
                .from(schema.logStreams)
                .where(eq(schema.logStreams.id, event.streamId))
                .limit(1);
              const linkRows = stream
                ? await db
                    .select({ systemId: schema.logStreamSystemLinks.systemId })
                    .from(schema.logStreamSystemLinks)
                    .where(eq(schema.logStreamSystemLinks.streamId, event.streamId))
                : [];
              const linkedSystemIds = linkRows.map((row) => row.systemId);
              const report = stream
                ? logSpikeProblemReport({ event, stream, linkedSystemIds })
                : null;
              if (report) await spikeProblems.report(report);
            } catch (error) {
              logger.warn(
                `logstream: failed to report the error-spike problem of ${event.streamId}: ${String(error)}`,
              );
            }
          },
        });
        // Contribute streams with a recent signal-worthy event to triage
        // (Home + the AI `system.issues` tool), gated per stream id.
        env.getExtensionPoint(triageIssueSourceExtensionPoint).register(
          createLogstreamTriageSource({ db, notifier: triageNotifier }),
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
          strategies: env.getExtensionPoint(healthCheckStrategyExtensionPoint),
          collectors: env.getExtensionPoint(healthCheckCollectorExtensionPoint),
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
        env.registerCleanup({ name: "flush-log-ingest", run: ingest.stop });

        // Contribute the "logstream" satellite telemetry handler so logs a
        // satellite forwards over the WS channel reach the same auth + pipeline
        // as the HTTP endpoints. satellite-backend owns the contract; we supply
        // the implementation (dependency inversion - see dependencies.md).
        env
          .getExtensionPoint(satelliteCapabilityExtensionPoint)
          .register(ingest.satelliteCapabilityHandler);

        // Contribute the telemetry "logs" sink: telemetry sources route their
        // normalized records through the SAME pipeline + stream config the push
        // endpoints use, so banding, rate limits, buffering and sampling apply
        // identically. Existence + display name resolve straight off the streams
        // table (the push path relies on the source token instead; there is no
        // shared "get stream by id" helper to reuse).
        env.getExtensionPoint(telemetrySinkExtensionPoint).register(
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
        );

        const { removeSystemLinks } = registerApi({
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
          onStreamDeleted: async ({ streamId }) => {
            await spikeProblems.deleteForSubject({ streamId });
          },
        });

        // Mute / unmute a pattern for alerting (propose/apply, `mutate`).
        // Hand-authored (not a projection) so the model passes a relative
        // `muteForHours` instead of an absolute timestamp.
        env
          .getExtensionPoint(aiToolExtensionPoint)
          .register(createSetPatternMutedTool());


        logger.debug("✅ Logstream backend init complete.");
        return {
          removeSystemLinks,
          maintenanceJobs: health.maintenanceJobs,
        };
      },

      afterPluginsReady: async ({ database, logger, onHook, emitHook, initResult }) => {
        const { removeSystemLinks, maintenanceJobs } = initResult;
        const db = database as SafeDatabase<typeof schema>;
        const onSystemDeleted = createSystemDeletedHandler({
          removeSystemLinks: ({ systemId }) =>
            removeSystemLinks({ systemId, emitHook }),
          logger,
        });
        // A deleted system takes its stream links with it.
        onCatalogResourceDeleted({
          onHook,
          resourceType: catalogResourceTypes.system,
          workerGroup: "logstream-system-cleanup",
          handler: async ({ id }) => {
            await onSystemDeleted({ systemId: id });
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
            workerGroup: "logstream-environment-cleanup",
            staleAfterSeconds: "never",
          },
        });
        // Phase 3: every plugin's router is now registered, so the retention
        // pass's cross-plugin reference resolution cannot 404.
        for (const job of maintenanceJobs) env.registerJob(job);
        await runUpgradeStep({
          name: "Redacting credentials in stored log samples",
          logger,
          run: () => redactStoredSamples({ db }),
        });
        await runUpgradeStep({
          name: "Removing data of deleted log streams",
          logger,
          run: () => deleteOrphanedStreamData({ db }),
        });
      },
    });
  },
});
