import { createBackendPlugin } from "@checkstack/backend-api";
import { gitopsProviderTypeExtensionPoint } from "@checkstack/gitops-backend-api";
import { pluginMetadata } from "./plugin-metadata";
import { githubProviderType } from "./provider-type";

export { githubProviderForm, githubProviderType } from "./provider-type";
export { deriveGitHubSourceUrl } from "./source-url";

/**
 * GitOps provider type for GitHub repositories: reads manifest files from
 * GitHub through the platform's provider-type extension point.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env
          .getExtensionPoint(gitopsProviderTypeExtensionPoint)
          .register(githubProviderType);
      },
    });
  },
});
