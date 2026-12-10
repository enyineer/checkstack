import { flattenAccessRules } from "@checkstack/common";
import fs from "node:fs";
import { createBackendPlugin, coreServices, onUnhandledError } from "@checkstack/backend-api";
import {
  pluginMetadata,
  REPORT_SEND_TIME_UTC,
  usageReportingCapabilities,
  usageReportingContract,
  usageReportingAccess,
} from "@checkstack/usage-reporting-common";
import * as schema from "./schema";
import { parseUsageReportingEnv } from "./env";
import {
  createUsageMetricsRegistry,
  usageMetricsExtensionPoint,
} from "./extension-point";
import {
  detectDeployment,
  sanitizeArch,
  sanitizeBackendId,
  sanitizeOs,
  sanitizeVersion,
  splitPlugins,
  type BasicFacts,
} from "./facts";
import { fingerprintError } from "./fingerprint";
import { createUsageRecorder } from "./recorder";
import { createStopAndFlush } from "./stop-and-flush";
import { runDailyReport } from "./report-job";
import { createUsageReportingRouter } from "./router";
import { createUsageReportingService } from "./service";
import { createDbUsageStore } from "./store";
import { resolveEffectiveLevel } from "./consent";

export {
  usageMetricsExtensionPoint,
  type UsageCounter,
  type UsageMetricsExtensionPoint,
  type SizeMetricDefinition,
  type FeatureGaugeDefinition,
  type FeatureCounterDefinition,
} from "./extension-point";

const DAILY_QUEUE = "usage-reporting-daily";
const DAILY_JOB_ID = "usage-reporting-daily-report";
const DAILY_WORKER_GROUP = "usage-reporting-daily-worker";
/**
 * 03:07 UTC: after the previous UTC day is complete, off the round hour. The
 * ingest Worker's snapshot cron is pinned to run after this time.
 */
const DAILY_CRON = `${REPORT_SEND_TIME_UTC.minute} ${REPORT_SEND_TIME_UTC.hour} * * *`;

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerAccessRules(flattenAccessRules(usageReportingAccess));
    env.registerCapabilities(Object.values(usageReportingCapabilities));

    // Domain plugins contribute sizes, gauges and counters through this point;
    // the registry exists from `register` so load order does not matter.
    const registry = createUsageMetricsRegistry();
    env.registerExtensionPoint(
      usageMetricsExtensionPoint,
      registry.extensionPoint,
    );

    // Stops the recorder and writes the buffered counters. Idempotent: runs on
    // a graceful process shutdown (the shutdown hook) AND when the plugin is
    // stopped or removed (the cleanup handler), whichever comes first.
    const stopAndFlush = createStopAndFlush();
    env.registerShutdownHook({
      name: "flush-usage-counters",
      timeoutMs: 5000,
      run: stopAndFlush.run,
    });
    env.registerCleanup(stopAndFlush.run);

    env.registerInit({
      schema,
      deps: {
        database: coreServices.database,
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        fetch: coreServices.fetch,
        queueManager: coreServices.queueManager,
        cacheManager: coreServices.cacheManager,
        platformInfo: coreServices.platformInfo,
        instanceRuntime: coreServices.instanceRuntime,
      },
      init: async ({
        database,
        rpc,
        logger,
        fetch,
        queueManager,
        cacheManager,
        platformInfo,
        instanceRuntime,
      }) => {
        const usageEnv = parseUsageReportingEnv({ env: process.env });
        for (const name of usageEnv.ignored) {
          logger.warn(`Ignoring invalid value of ${name}.`);
        }

        const store = createDbUsageStore({ db: database });
        const secondary = !instanceRuntime.isDefault;

        // Declared up front: the recorder reads the level through the service
        // and the service tells the recorder about decisions.
        const readLevel = async () => {
          const state = await store.ensureState({
            newInstallationId: crypto.randomUUID(),
          });
          return resolveEffectiveLevel({
            state,
            envOverride: usageEnv.override,
          }).level;
        };
        const recorder = createUsageRecorder({
          store,
          // A secondary (preview) instance never collects.
          readLevel: async () => (secondary ? "off" : await readLevel()),
          readFirstPartyPluginIds: async () =>
            splitPlugins({ plugins: await platformInfo.listLoadedPlugins() })
              .firstPartyIds,
          onError: (error) => logger.debug("Usage reporting recorder error", error),
        });

        const loadFacts = async (): Promise<BasicFacts> => {
          const plugins = splitPlugins({
            plugins: await platformInfo.listLoadedPlugins(),
          });
          return {
            version: sanitizeVersion({ version: platformInfo.releaseVersion }),
            deployment: detectDeployment({
              env: process.env,
              dockerEnvExists: fs.existsSync("/.dockerenv"),
            }),
            runtime: {
              bun: sanitizeVersion({ version: process.versions.bun ?? "unknown" }),
              os: sanitizeOs({ os: process.platform }),
              arch: sanitizeArch({ arch: process.arch }),
            },
            infrastructure: {
              queue: sanitizeBackendId({ id: queueManager.getActivePlugin() }),
              cache: sanitizeBackendId({ id: cacheManager.getActivePlugin() }),
            },
            firstPartyPlugins: plugins.firstParty,
            firstPartyPluginIds: plugins.firstPartyIds,
            thirdPartyPluginCount: plugins.thirdPartyCount,
          };
        };

        const service = createUsageReportingService({
          store,
          env: usageEnv,
          releaseVersion: platformInfo.releaseVersion,
          registry,
          loadFacts,
          recorder,
          onCollectError: ({ what, error }) =>
            logger.debug(`Usage reporting: ${what} failed`, error),
        });

        rpc.registerRouter(
          createUsageReportingRouter({ service, recorder }),
          usageReportingContract,
        );

        // Counters from contributing plugins land in the recorder's buffer.
        registry.attachSink(({ key, by }) => recorder.recordFeature({ key, by }));
        const stopRecorder = recorder.start();
        // Write the buffered counters on shutdown or when the plugin is removed.
        stopAndFlush.add(async () => {
          stopRecorder();
          await recorder.flush();
        });

        // Backend error fingerprints (errors level only; the recorder gates).
        onUnhandledError(({ error, pluginId }) => {
          recorder.recordBackendError({
            fingerprint: fingerprintError({ error, pluginId }),
          });
        });

        // One report per cluster per day: a recurring job on a work-queue
        // consumer group, so exactly one pod handles each fire.
        const queue = queueManager.getQueue<Record<string, never>>(DAILY_QUEUE);
        await queue.consume(
          async () => {
            const result = await runDailyReport({
              store,
              service,
              fetch: (input, init) => fetch.fetch(input, init),
              endpoint: usageEnv.endpoint,
              isSecondaryInstance: secondary,
              log: (message) => logger.debug(message),
            });
            logger.debug(`Usage reporting daily job: ${result.outcome}`);
            // Throw on failure so the queue's normal retry applies.
            if (result.outcome === "failed") {
              throw new Error(`usage report not sent (${result.status})`);
            }
          },
          { consumerGroup: DAILY_WORKER_GROUP, maxRetries: 2 },
        );
        await queue.scheduleRecurring(
          {},
          { jobId: DAILY_JOB_ID, cronPattern: DAILY_CRON },
        );
      },
    });
  },
});
