import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { scriptPackageRootRef } from "@checkstack/script-packages-backend-api";
import { ScriptHealthCheckStrategy } from "./strategy";
import { pluginMetadata } from "./plugin-metadata";
import { createSandboxReportLogger } from "./sandbox-report";
import { ExecuteCollector } from "./execute-collector";
import {
  InlineScriptCollector,
  defaultInlineScriptExecutor,
} from "./inline-script-collector";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {
        logger: coreServices.logger,
        packages: scriptPackageRootRef,
      },
      init: async ({ logger, packages }) => {
        const strategies = env.getExtensionPoint(
          healthCheckStrategyExtensionPoint,
        );
        const collectors = env.getExtensionPoint(
          healthCheckCollectorExtensionPoint,
        );
        logger.debug("🔌 Registering Script Health Check Strategy...");
        // The GLOBAL sandbox policy is owned by `script-packages` (the single
        // source of truth). On the CORE pod it registers the one process-wide
        // policy provider every runner resolves through, so this plugin does
        // NOT register a competing provider (the old per-plugin registration
        // read a DIFFERENT plugin-scoped row → last-writer-wins). On the
        // SATELLITE runtime the satellite registers its own RELAY-backed
        // provider at startup (see `core/satellite/src/index.ts`), which fails
        // closed until the first policy relay arrives.
        //
        // The one-time startup capability/readiness log is emitted IN PROCESS
        // by `script-packages` itself (the single policy owner), so this plugin
        // no longer makes a `getSandboxPolicy` RPC at init — that self-loop POST
        // 404'd whenever this plugin initialized before `script-packages`
        // mounted its router. The runner's enforcement path is unchanged: it
        // resolves the active policy through `script-packages`' provider.
        const onSandboxReport = createSandboxReportLogger({ logger });
        const strategy = new ScriptHealthCheckStrategy(undefined, onSandboxReport);
        strategies.register(strategy);
        collectors.register(new ExecuteCollector());
        // The inline TS collector imports the npm packages an admin added. The
        // service answers on core and on a satellite. A check keeps running with
        // the installed set while a newer one is being put in place.
        collectors.register(
          new InlineScriptCollector(
            defaultInlineScriptExecutor,
            () => packages.resolve({ set: "installed" }),
            onSandboxReport,
          ),
        );
      },
    });
  },
});

export { pluginMetadata } from "./plugin-metadata";
