import { createBackendPlugin } from "@checkstack/backend-api";
import { gitopsProviderTypeExtensionPoint } from "@checkstack/gitops-backend-api";
import { pluginMetadata } from "./plugin-metadata";
import { gitlabProviderType } from "./provider-type";

export { gitlabProviderForm, gitlabProviderType } from "./provider-type";
export { deriveGitLabSourceUrl } from "./source-url";

/**
 * GitOps provider type for GitLab repositories: reads manifest files from
 * GitLab through the platform's provider-type extension point.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env
          .getExtensionPoint(gitopsProviderTypeExtensionPoint)
          .register(gitlabProviderType);
      },
    });
  },
});
