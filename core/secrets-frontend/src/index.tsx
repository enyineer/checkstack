import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  secretsSettingsPage,
  pluginMetadata,
} from "@checkstack/secrets-common";

/**
 * Frontend plugin for the Secrets platform.
 *
 * Route: `/settings/secrets` -> Settings > Organization > Secrets (list with
 * usage, owning team and rotation; storage status). Reachable with
 * `secrets.manage` or a team grant that lets the person change a secret
 * (owner/editor/creator). `secrets.read` is a default rule every signed-in user
 * holds, so it never reveals this page; secret pickers keep reading names
 * through the read procedures.
 *
 * Route: `/settings/secrets/backend/setup` -> the storage backend setup page
 * (pick the backend, its settings, a connection test, and an explained,
 * confirmed switch). Needs global `secrets.manage`.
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
          // Choose and set up the storage backend (gated on the procedure that
          // saves it: `secrets.manage`, global).
          "/backend/setup": () =>
            import("./pages/BackendSetupPage").then((m) => ({
              default: m.BackendSetupPage,
            })),
          "/secret/:name": () =>
            import("./pages/SecretDetailPage").then((m) => ({
              default: m.SecretDetailPage,
            })),
        },
      },
    ],
  },
});

export { useSecretNames } from "./useSecretNames";
export { SecretPicker, matchSecretNames, secretPickerReads } from "./components/SecretPicker";
export type { SecretPickerProps } from "./components/SecretPicker";
export { SecretCreate, secretNameProblem } from "./components/SecretCreate";
