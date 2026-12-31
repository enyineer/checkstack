import { createBackendPlugin } from "@checkstack/backend-api";
import { automationActionExtensionPoint, automationArtifactTypeExtensionPoint } from "@checkstack/automation-backend-api";
import { scriptPackageRootRef } from "@checkstack/script-packages-backend-api";
import { pluginMetadata } from "./plugin-metadata";
import {
  createScriptRunAction,
  scriptResultArtifactType,
  shellResultArtifactType,
  shellRunAction,
} from "./automations";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // The TS `run_script` action finds the npm packages an admin added at run
    // time, and only runs with the configured set.
    env.registerInit({
      deps: { packages: scriptPackageRootRef },
      init: async ({ packages }) => {
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .register(shellResultArtifactType);
        env
          .getExtensionPoint(automationArtifactTypeExtensionPoint)
          .register(scriptResultArtifactType);
        // Shell scripts run via `sh -c` and don't resolve npm modules, so the
        // shell action needs no resolution root.
        env
          .getExtensionPoint(automationActionExtensionPoint)
          .register(shellRunAction);

        // The GLOBAL sandbox policy is owned by `script-packages` (the single
        // source of truth). It registers the one process-wide policy provider
        // that every script runner on this pod resolves through, so this plugin
        // does NOT register a competing provider (the old per-plugin
        // registration read a DIFFERENT plugin-scoped row → last-writer-wins).
        //
        // The one-time startup capability/readiness log is emitted IN PROCESS
        // by `script-packages` itself (the single policy owner), so this plugin
        // no longer makes a `getSandboxPolicy` RPC at init — that self-loop POST
        // 404'd whenever this plugin initialized before `script-packages`
        // mounted its router. The runner's enforcement path is unchanged: it
        // resolves the active policy through `script-packages`' provider.
        const scriptRunAction = createScriptRunAction({
          getResolutionRoot: () => packages.resolve({ set: "configured" }),
        });
        env
          .getExtensionPoint(automationActionExtensionPoint)
          .register(scriptRunAction);
      },
    });
  },
});
