import { access, accessPair } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the Secrets platform.
 *
 * `read` lets a user see secret NAMES + metadata (never values), e.g. for
 * the `${{ secrets.* }}` editor autocomplete. `manage` lets a user create,
 * rotate, and delete secrets and configure the active backend.
 */
export const secretsAccess = {
  secret: accessPair(
    "secret",
    {
      read: {
        description: "View secret names and metadata (never values)",
        isDefault: true,
      },
      manage: {
        description: "Create, rotate, delete secrets and configure backends",
      },
    },
    {
      pluginId: pluginMetadata.pluginId,
    },
  ),
  /**
   * Reference (USE) named secrets via `${{ secrets.NAME }}` in a configuration
   * you author - a health check, an automation action's `secretEnv`, ... - when
   * you do NOT hold the global manage rule of the resource you are saving.
   *
   * Without it, a team-scoped manager could point a check / script they own at
   * an arbitrary platform secret and exfiltrate its value. Holders of the
   * resource's GLOBAL manage rule (and `*` admins) may reference secrets
   * without it. Deliberately NOT default-granted. Qualified id:
   * `secrets.secret.use.manage`.
   */
  use: access(
    "secret.use",
    "manage",
    "Reference secrets (${{ secrets.NAME }}) in configurations you author without global manage of that resource",
    { pluginId: pluginMetadata.pluginId },
  ),
};

/** All access rules for registration with the plugin system. */
export const secretsAccessRules = [
  secretsAccess.secret.read,
  secretsAccess.secret.manage,
  secretsAccess.use,
];
