import { onUnhandledError } from "@checkstack/backend-api/host";
import fs from "node:fs";
import {
  createBackendPlugin,
  coreServices,
} from "@checkstack/backend-api";
import {
  pluginMetadata,
  usageReportingCapabilities,
  usageReportingContract } from "@checkstack/usage-reporting-common";
import { outboundNetworkRef } from "@checkstack/outbound-proxy-backend-api";
import * as schema from "./schema";
import { parseUsageReportingEnv } from "./env";
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";
import { createUsageMetricsRegistry } from "./extension-point";
import {
  detectDeployment,
  sanitizeArch,
  knownBackendId,
  sanitizeOs,
  sanitizeVersion,
  splitPlugins,
  type BasicFacts,
} from "./facts";
import { fingerprintError } from "./fingerprint";
import { createUsageRecorder } from "./recorder";
import { createStopAndFlush } from "./stop-and-flush";
import { runDailyReport, SEND_TIMEOUT_MS } from "./report-job";
import { dailyReportJob } from "./jobs";
import { createUsageReportingRouter } from "./router";
import { createUsageReportingService } from "./service";
import { createDbUsageStore } from "./store";
import { resolveEffectiveLevel } from "./consent";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerCapabilities(Object.values(usageReportingCapabilities));

    // Domain plugins contribute sizes, gauges and counters through this point;
    // the registry exists from `register` so load order does not matter.
    const registry = createUsageMetricsRegistry();
    env.registerExtensionPoint({ ref: usageMetricsExtensionPoint, create: registry.extensionPoint }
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
    env.registerCleanup({ name: "stop-usage-reporting", run: stopAndFlush.run });

    env.registerInit({
      schema,
      deps: {
        database: coreServices.database,
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        queueManager: coreServices.queueManager,
        cacheManager: coreServices.cacheManager,
        platformInfo: coreServices.platformInfo,
        instanceRuntime: coreServices.instanceRuntime,
        network: outboundNetworkRef,
      },
      init: async ({
        database,
        rpc,
        logger,
        queueManager,
        cacheManager,
        platformInfo,
        instanceRuntime,
        network,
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
              queue: knownBackendId({ kind: "queue", id: queueManager.getActivePlugin() }),
              cache: knownBackendId({ kind: "cache", id: cacheManager.getActivePlugin() }),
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

        rpc.registerRouter({
          router: createUsageReportingRouter({ service, recorder }),
          contract: usageReportingContract,
        }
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
        env.registerJob({
          ...dailyReportJob,
          run: async ({ logger: jobLogger }) => {
            // The report goes to a public endpoint, so it MUST use the external
            // fetch (no internal service JWT) of the outbound network service:
            // the configured proxy and trusted certificates, read per run so a
            // change applies. Mirror rules never apply to a POST.
            const result = await runDailyReport({
              store,
              service,
              fetch: network.externalFetch({
                userAgent: `checkstack-usage-report/${platformInfo.releaseVersion}`,
                timeoutMs: SEND_TIMEOUT_MS,
              }),
              endpoint: usageEnv.endpoint,
              isSecondaryInstance: secondary,
              log: (message) => jobLogger.debug(message),
            });
            jobLogger.debug(`Usage reporting daily job: ${result.outcome}`);
            // Throw on failure so the queue's normal retry applies.
            if (result.outcome === "failed") {
              throw new Error(`usage report not sent (${result.status})`);
            }
          },
        });
      },
    });
  },
});
