import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";
import {
  dashboardBlockExtensionPoint,
} from "@checkstack/dashboards-backend-api";
import {
  CATALOG_SYSTEM_ENTITY_KIND,
} from "@checkstack/catalog-backend-api";
import { entityExtensionPoint } from "@checkstack/automation-backend-api";
import { clearDeletedEnvironment } from "./environment-cleanup";
import {
  createResourceDeletedListener,
  createSystemDeletedHandler,
} from "./resource-deleted-listener";
import { metricSnapshotReader } from "./dashboard-snapshot-readers";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend-api";
import {
  runUpgradeStep,
  coreHooks,
  createBackendPlugin,
  coreServices,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { eq, inArray } from "drizzle-orm";
import {
  pluginMetadata,
  metricstreamResource,
  metricstreamCapabilities,
  metricDataSourceSpec,
  METRICSTREAM_IMPORTANT_EVENT,
  metricstreamSettingsSection,
  metricScrapeFailingProblem,
  metricstreamAlertType,
} from "@checkstack/metricstream-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import {
  satelliteCapabilityExtensionPoint,
} from "@checkstack/satellite-backend-api";
import {
  telemetrySinkExtensionPoint,
  telemetrySourceExtensionPoint,
  telemetryPushTokenVerifierRef,
  telemetrySourceLifecycleRef,
} from "@checkstack/telemetry-backend-api";
import * as schema from "./schema";
import {
  createTriageChangeNotifier,
  triageIssueSourceExtensionPoint,
  withTriageNotify,
} from "@checkstack/triage-backend-api";
import { createMetricstreamTriageSource } from "./triage-source";
import { createMetricstreamTelemetrySink } from "./telemetry-sink";
import { registerSatelliteCapabilities } from "./satellite/setup";
import { createStorage } from "./storage";
import { createImportantEventRecorder } from "./events/recorder";
import {
  createPrometheusScrapeSourceType,
} from "./sources/prometheus/source-type";
import { createMetricstreamPushSourceType } from "./sources/push/source-type";
import { rekeyMigratedScrapeBearers } from "./sources/prometheus/rekey";
import { registerSources } from "./sources/setup";
import { registerIngest } from "./ingest/setup";
import { registerHealthIntegration } from "./health/setup";
import { createMaintenanceJobs } from "./health/maintenance";
import { registerApi } from "./api/setup";
import {
  catalogSystemResource,
} from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import { problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import {
  buildScrapeFailingDispatch,
  linkedSystemIds,
  loadMetricStream,
  scrapeProblemReport,
} from "./problems";
import { buildMetricstreamGuidance } from "./ai/guidance";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { metricstreamTourContribution } from "@checkstack/metricstream-common";

/**
 * Metric stream backend plugin. Thin orchestration: it builds the shared
 * storage, recorder and source registry, then hands each area its setup function
 * (ingest / sources / health / api / maintenance). Those setup functions are the
 * seams the Phase-C agents implement; Phase B2 ships them as compiling stubs.
 *
 * Metrics enter through two directly-wired push endpoints (OTLP, native) and
 * through the telemetry platform: the plugin contributes the "metrics" SINK, the
 * `push` source type (whose per-instance tokens the platform mints - metricstream
 * only serves the endpoints and verifies presented tokens), and the
 * `prometheus-scrape` PULL source type to the platform's extension points (the
 * former private metric-source extension point is gone - the platform is the one
 * pluggable source seam).
 */
export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Team access inheritance: a stream follows the system(s) it is linked to.
    // Configuration kind: a role on ANY linked system reads it; changing it needs
    // the Editor role on EVERY linked system.
    const metricstreamRegistration = env.registerResource({
      resource: metricstreamResource,
      inherits: { parent: catalogSystemResource, kind: "configuration" },
    });
    env.registerCapabilities(Object.values(metricstreamCapabilities));

    env.registerInit({
      schema,
      clients: { notification: NotificationApi },
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        signalService: coreServices.signalService,
        cacheManager: coreServices.cacheManager,
        rpcClient: coreServices.rpcClient,
        eventBus: coreServices.eventBus,
        auth: coreServices.auth,
        instanceRuntime: coreServices.instanceRuntime,
        advisoryLock: coreServices.advisoryLock,
        secrets: coreServices.secrets,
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
        rpcClient,
        eventBus,
        auth,
        instanceRuntime,
        advisoryLock,
        pushTokenVerifier,
        sourceLifecycle,
        secrets,
      }) => {
        const { resolver: secretResolver, internal: internalSecrets } = secrets;
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(metricstreamTourContribution);
        // Describe this plugin's dashboard building blocks to AI agents.
        // ... with its wall-screen snapshot reader, so a dashboard wall link can show it.
        env.getExtensionPoint(dashboardBlockExtensionPoint).register({
          kind: "dataSource",
          ...metricDataSourceSpec,
          snapshot: metricSnapshotReader,
        });

        // How to build a metric health check well (ratios, the no-data trap).
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildMetricstreamGuidance()) {
          aiGuidance.register(section);
        }

        // Satellite capability contribution (dependency inversion: metricstream, a
        // DOMAIN plugin, CONTRIBUTES handlers to satellite-backend, the platform
        // host). The handle is captured here; the handler is registered in init()
        // once the sink / auth / db exist (registration is buffered, so this is
        // load-order safe).
        const satelliteCapabilities = env.getExtensionPoint(
          satelliteCapabilityExtensionPoint,
        );

        // Telemetry SOURCE-TYPE contribution: metricstream contributes the
        // "prometheus-scrape" pull source type to the telemetry platform (which owns
        // scheduling + satellite dispatch). Captured here; registered in init() once
        // secretResolver exists (buffered behind the point, load-order safe).
        const telemetrySource = env.getExtensionPoint(telemetrySourceExtensionPoint);

        // Telemetry SINK contribution (dependency inversion: metricstream OWNS the
        // "metrics" signal and contributes its sink to the telemetry platform). The
        // handle is captured here; the sink is registered in init() once the shared
        // ingest sink + db exist (registration is buffered behind the point, so this
        // is load-order safe - mirrors satelliteCapabilities above).
        const telemetrySink = env.getExtensionPoint(telemetrySinkExtensionPoint);

        // Settings > Organization > Telemetry (palette, findSettings).
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { sections: [metricstreamSettingsSection] },
        });
        // The runtime injects the plugin's schema-scoped db typed as
        // `SafeDatabase<Record<string, unknown>>`; narrow it to this plugin's
        // schema. Established repo pattern (see e.g. announcement-backend).
        const db = database as SafeDatabase<typeof schema>;
        // Problems: "Metric scrape failing". The prometheus source type reports
        // every failure at or past the threshold (`bad`) and the first success
        // after failures (`clear`). Messages go to followers of the systems the
        // stream is linked to. Registered in init (not allowed from register()).
        const scrapeProblems = env
          .getExtensionPoint(problemKindExtensionPoint)
          .register({ kind: metricScrapeFailingProblem,
            notify: async (context) => {
              const streamId = context.problem.key.streamId;
              const stream = await loadMetricStream({ db, streamId });
              const dispatch = buildScrapeFailingDispatch({
                context,
                systemIds: await linkedSystemIds({ db, streamId }),
                streamName: stream?.name ?? streamId,
              });
              if (dispatch) await notificationClient.notifyFollowers(dispatch);
            },
          });
        env
          .getExtensionPoint(notificationFollowExtensionPoint)
          .registerAlertType(metricstreamAlertType);

        const storage = createStorage({ db });
        // Every recorded important event (spike, ...) also tells triage its
        // metricstream issues may have changed (it evicts its shared-cache entry).
        const triageNotifier = createTriageChangeNotifier();
        const recorderSignals = withTriageNotify({
          signalService,
          signals: [METRICSTREAM_IMPORTANT_EVENT],
          notifier: triageNotifier,
        });
        const recorder = createImportantEventRecorder({
          db,
          signalService: recorderSignals,
          logger,
        });
        // Contribute streams with a recent signal-worthy event to triage
        // (Home + the AI `system.issues` tool), gated per stream id.
        env.getExtensionPoint(triageIssueSourceExtensionPoint).register(
          createMetricstreamTriageSource({ db, notifier: triageNotifier }),
        );

        const ingest = registerIngest({
          rpc,
          db,
          storage,
          recorder,
          cacheManager,
          signalService,
          logger,
          instanceRuntime,
          verifier: pushTokenVerifier,
          eventBus,
        });
        // Final flush + timer teardown so the last buffered datapoints are not
        // dropped: on a graceful process shutdown (the hook, with its own time
        // budget, after telemetry stopped feeding the sinks) AND when the
        // plugin is removed (the cleanup). stop() is idempotent. Only THIS
        // pod's buffer is written.
        env.registerShutdownHook({
          name: "flush-metric-ingest",
          run: () => ingest.stop(),
        });
        env.registerCleanup({ name: "flush-metric-ingest", run: ingest.stop });

        // Wire the OTLP + native metric PUSH endpoints against the shared sink.
        registerSources({
          rpc,
          sink: ingest.sink,
          auth: ingest.auth,
          verifier: pushTokenVerifier,
          logger,
          configResolver: ingest.configResolver,
        });

        // Contribute the "push" telemetry source type: a push instance owns a
        // platform-minted `ckms_` token; metricstream serves the OTLP + native
        // endpoints and verifies presented tokens through the push verifier. The
        // qualified id `metricstream.push` matches the telemetry migration that
        // promoted the legacy token rows into push source instances.
        telemetrySource.register(
          createMetricstreamPushSourceType(),
        );

        // Contribute the "prometheus-scrape" telemetry source type. The platform
        // owns its scheduling (core reconciler) and satellite dispatch (generic
        // telemetry-pull capability); the execute closes over `secretResolver` so
        // a `${{ secrets.NAME }}` bearer reference resolves at run time.
        telemetrySource.register(
          createPrometheusScrapeSourceType({
            secretResolver,
            recorder,
            onScrapeHealth: async (event) => {
              const stream = await loadMetricStream({ db, streamId: event.streamId });
              if (stream) {
                const systemIds = await linkedSystemIds({ db, streamId: event.streamId });
                await scrapeProblems.report(scrapeProblemReport({ event, stream, systemIds }));
              }
            },
          }),
        );

        // One-shot: re-key any MIGRATED scrape-target bearer (a metricstream
        // inline-secret marker) into telemetry's own secret store. Deferred to
        // afterPluginsReady since it re-stores via telemetry's update RPC.
        const runScrapeBearerRekey = async () => {
          if (!rpcClient) {
            logger.warn(
              "metricstream: rpcClient unavailable; skipping migrated scrape-bearer re-key",
            );
            return;
          }
          await runUpgradeStep({
            name: "Moving bearer tokens of Prometheus sources to telemetry",
            logger,
            run: () =>
              rekeyMigratedScrapeBearers({
            rpcClient,
            internalSecrets,
            advisoryLock,
            logger,
              }),
          });
        };

        // Contribute the telemetry "metrics" sink: telemetry sources route their
        // normalized points through the SAME shared ingest sink the push/scrape
        // paths use (clamping, buffering, cardinality caps and folding all apply
        // uniformly). Existence + display name resolve straight off the streams
        // table (the push path relies on the source token instead; there is no
        // shared "get stream by id" helper to reuse).
        telemetrySink.register(
          createMetricstreamTelemetrySink({
            resolveStream: async (streamId) => {
              const [row] = await db
                .select({
                  id: schema.metricStreams.id,
                  name: schema.metricStreams.name,
                })
                .from(schema.metricStreams)
                .where(eq(schema.metricStreams.id, streamId))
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
                  id: schema.metricStreams.id,
                  name: schema.metricStreams.name,
                })
                .from(schema.metricStreams)
                .where(inArray(schema.metricStreams.id, streamIds));
              for (const row of rows) resolved[row.id] = row;
              return resolved;
            },
            // List all streams (id + name) for the telemetry binding picker; the
            // sink filters them to the caller's manageable subset.
            listStreams: async () =>
              db
                .select({
                  id: schema.metricStreams.id,
                  name: schema.metricStreams.name,
                })
                .from(schema.metricStreams),
            sink: ingest.sink,
            auth,
            logger,
          }),
        );

        // Contribute the satellite forward capability (a receiver forwards push
        // telemetry it accepted for a stream). Feeds the SAME sink the push path
        // uses; never duplicates fold logic. (Satellite-side scraping is now the
        // platform's generic telemetry-pull capability - see the source type.)
        registerSatelliteCapabilities({
          registry: satelliteCapabilities,
          db,
          sink: ingest.sink,
          auth: ingest.auth,
          verifier: pushTokenVerifier,
          logger,
        });

        const health = registerHealthIntegration({
          rpc,
          db,
          storage,
          cacheManager,
          rpcClient,
          logger,
          strategies: env.getExtensionPoint(healthCheckStrategyExtensionPoint),
          collectors: env.getExtensionPoint(healthCheckCollectorExtensionPoint),
        });

        // Registered from afterPluginsReady (cross-plugin RPC in the retention
        // pass).
        const maintenanceJobs = createMaintenanceJobs({
          db,
          getReferencedMetricNames: health.getReferencedMetricNames,
          // Silence events fire the live METRICSTREAM_IMPORTANT_EVENT signal
          // through the shared recorder instead of a bare insert.
          recorder,
        });

        const { removeSystemLinks } = registerApi({
          rpc,
          db,
          storage,
          logger,
          registration: metricstreamRegistration,
          rpcClient,
          sourceLifecycle,
          // Caller-scoped system-links readability gate re-enters the router over
          // the internal URL (same convention as status-page's publish gate).
          internalUrl: process.env.INTERNAL_URL || "http://localhost:3000",
          onStreamDeleted: async ({ streamId }) => {
            await scrapeProblems.deleteForSubject({ streamId });
          },
        });




        logger.debug("✅ Metricstream backend init complete.");
        return { removeSystemLinks, maintenanceJobs, runScrapeBearerRekey };
      },

      afterPluginsReady: async ({ database, logger, onHook, emitHook, initResult }) => {
        const { removeSystemLinks, maintenanceJobs, runScrapeBearerRekey } =
          initResult;
        const { onEntityChanged } = env.getExtensionPoint(entityExtensionPoint);

        const db = database as SafeDatabase<typeof schema>;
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
            workerGroup: "metricstream-environment-cleanup",
            staleAfterSeconds: "never",
          },
        });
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
            workerGroup: "metricstream-system-cleanup",
            staleAfterSeconds: "never",
          },
        });
        // Phase 3: cross-plugin RPC is now routable; start the recurring
        // rollup/retention/silence jobs, then re-key any migrated scrape bearers
        // (both need the router up).
        for (const job of maintenanceJobs) env.registerJob(job);
        await runScrapeBearerRekey();
      },
    });
  },
});

export { type MetricIngestSink } from "./sources/ingest-sink";
