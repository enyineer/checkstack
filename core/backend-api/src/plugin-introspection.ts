import type { AccessRule, Text } from "@checkstack/common";

/** One team-scopable resource kind derived from the registered contracts. */
export interface PluginResourceKind {
  resourceType: string;
  label: Text;
  /** Plural of `label` ("Health checks"). */
  labelPlural: Text;
  pluginId: string;
  /** True when a team can be granted the authority to create that type. */
  createCapable: boolean;
}

/**
 * What the host knows about the loaded plugin set. Offered to platform plugins
 * through `hostServices.pluginIntrospection`.
 */
export interface PluginIntrospection {
  /** Every access rule registered by the loaded plugins (qualified ids). */
  getAllAccessRules(): AccessRule[];
  /**
   * Qualified ids of access rules an anonymous caller can actually use (rules
   * required by at least one `public` procedure, or declared `isPublic`). Used
   * to guard the role editor against granting inert permissions to the
   * anonymous role.
   */
  getAnonymousUsableAccessRuleIds(): string[];
  /**
   * Team-scopable resource kinds derived from the registered contracts (any
   * procedure whose access rule carries `instanceAccess`). Used by the teams
   * admin UI.
   */
  getResourceKinds(): PluginResourceKind[];
  /**
   * The loaded plugins that were renamed, with the ids they were known by
   * (oldest first). Whoever stores ids that start with a plugin id (roles, team
   * grants) carries them over to the new id.
   */
  getRenamedPlugins(): Array<{ pluginId: string; previousPluginIds: string[] }>;
}
