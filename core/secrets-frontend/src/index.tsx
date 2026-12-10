import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  secretsSettingsPage,
  pluginMetadata,
} from "@checkstack/secrets-common";

/**
 * Frontend plugin for the Secrets platform.
 *
 * Route: `/settings/secrets` -> Settings > Organization > Secrets (list with
 * usage, owner team and rotation; storage backend). Reachable with
 * `secrets.manage` or a team grant that lets the person change a secret
 * (owner/editor/creator). `secrets.read` is a default rule every signed-in user
 * holds, so it never reveals this page; secret pickers keep reading names
 * through the read procedures.
 *
 * Secret VALUES are write-only: the create/rotate forms accept a value but
 * no endpoint ever returns one. The list shows only name + metadata +
 * `hasValue`.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: secretsSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/SecretsSettingsPage").then((m) => ({
            default: m.SecretsSettingsPage,
          })),
        // Secret detail: the same gate as the list. Never shows the value.
        subRouteLoads: {
          "/:name": () =>
            import("./pages/SecretDetailPage").then((m) => ({
              default: m.SecretDetailPage,
            })),
        },
      },
    ],
  },
});

export { useSecretNames } from "./useSecretNames";
