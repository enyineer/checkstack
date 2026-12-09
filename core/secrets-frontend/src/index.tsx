import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  secretsRoutes,
  secretsAccess,
  secretsResourceTypes,
  secretsSettingsPage,
  pluginMetadata,
} from "@checkstack/secrets-common";
import { KeyRound } from "lucide-react";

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
  routes: [
    {
      route: secretsRoutes.routes.home,
      load: () =>
        import("./pages/SecretsSettingsPage").then((m) => ({
          default: m.SecretsSettingsPage,
        })),
      accessRule: secretsAccess.secret.manage,
      // Team-scoped secret owners/editors/creators reach the page through
      // their team grant.
      manageCapability: { objectType: secretsResourceTypes.secret },
      nav: {
        icon: KeyRound,
      },
    },
    {
      // Secret detail: the same gates as the list. Never shows the value.
      route: secretsRoutes.routes.detail,
      load: () =>
        import("./pages/SecretDetailPage").then((m) => ({
          default: m.SecretDetailPage,
        })),
      accessRule: secretsAccess.secret.manage,
      manageCapability: { objectType: secretsResourceTypes.secret },
    },
  ],
  settings: {
    pages: [{ descriptor: secretsSettingsPage, sectionLayout: "stack" }],
  },
});

export { useSecretNames } from "./useSecretNames";
