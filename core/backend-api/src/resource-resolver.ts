import type { ResourceType } from "@checkstack/common";
import { ResourceInheritanceRegistry } from "./resource-inheritance";

/**
 * Cross-plugin resource resolution.
 *
 * Team grants are stored as opaque `(resourceType, resourceId)` rows. The auth
 * backend (which serves the Teams admin UI) needs to turn those ids into human
 * names, and to let an admin SEARCH a plugin's resources to grant a team access
 * to one — but it must not depend on catalog/healthcheck/etc. (no reverse deps).
 *
 * Each owning plugin registers a {@link ResourceResolver} for its team-scopable
 * resource types into the shared {@link ResourceResolverRegistry} at init time.
 * The registry is an in-process singleton; checkstack is a modular monolith, so
 * every pod loads all plugins and builds an identical registry — a lookup is
 * deterministic on every pod (no cross-pod state).
 */
export interface ResourceResolver {
  /**
   * Qualified id of the access rule that globally grants READ on this type
   * (e.g. `catalog.system.read`). Consumers that show a resource's name to a
   * user without going through the owning plugin's own router (the navigation
   * plugin's Starred / Recent) use it, together with the team grants, to check
   * that the user may still read the resource. Without it such a consumer
   * cannot check access and must not show the resource.
   */
  readAccessRuleId?: string;

  /**
   * Resolve resource ids of this type to display names. Unknown ids may be
   * omitted from the returned map (the caller falls back to showing the id).
   */
  resolveNames(resourceIds: string[]): Promise<Map<string, string>>;

  /**
   * Search resources of this type by a free-text query, for the "grant a team
   * access to a resource" picker. Returns at most `limit` matches.
   */
  search(query: string, limit: number): Promise<Array<{ id: string; name: string }>>;
}

/**
 * Registry of {@link ResourceResolver}s keyed by qualified resource type
 * (`{pluginId}.{resource}`, e.g. "catalog.system"). Plugins call `register`
 * in their init; the auth backend reads via `get`.
 */
export class ResourceResolverRegistry {
  private readonly resolvers = new Map<string, ResourceResolver>();

  /**
   * Team access inheritance: child types register how they attach to a parent
   * system here (see {@link ResourceInheritanceRegistry}). Hosted on this
   * registry because it is the one shared, in-process, per-type registry every
   * domain plugin and the auth backend already receive.
   */
  readonly inheritance = new ResourceInheritanceRegistry();

  /**
   * Register a resolver. Accepts only a branded {@link ResourceType} (a
   * `defineResource(...).type`); a raw string does not compile. Plugins do not
   * call this: `env.registerResource(...).provide({ resolver })` does.
   */
  register(resourceType: ResourceType, resolver: ResourceResolver): void {
    this.resolvers.set(resourceType, resolver);
  }

  get(resourceType: string): ResourceResolver | undefined {
    return this.resolvers.get(resourceType);
  }

  has(resourceType: string): boolean {
    return this.resolvers.has(resourceType);
  }

  resolverTypes(): string[] {
    return [...this.resolvers.keys()];
  }
}
