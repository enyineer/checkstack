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
 * `secrets.read` (the list reads are `typeScoped` on the read rule) or a team
 * grant on a secret; write controls are gated per row / per action inside.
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
      accessRule: secretsAccess.secret.read,
      // Team-scoped secret owners reach the page through their team grant.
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
      accessRule: secretsAccess.secret.read,
      manageCapability: { objectType: secretsResourceTypes.secret },
    },
  ],
  settings: {
    pages: [{ descriptor: secretsSettingsPage, sectionLayout: "stack" }],
  },
});

export { useSecretNames } from "./useSecretNames";
