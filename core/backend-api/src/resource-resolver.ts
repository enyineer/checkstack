import type {
  AccessRule,
  LucideIconName,
  ResourceType,
} from "@checkstack/common";
import { createOwnedRegistry } from "./owned-registry";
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
   * The access rule that globally grants READ on this type (the resource's
   * own `read` rule, e.g. `catalogAccess.system.read`). Consumers that show a
   * resource's name to a user without going through the owning plugin's own
   * router (the navigation plugin's Starred / Recent) use it, together with
   * the team grants, to check that the user may still read the resource. The
   * platform sets it from the resource definition; without it such a consumer
   * cannot check access and must not show the resource.
   */
  readAccess?: AccessRule;

  /**
   * Resolve resource ids of this type to what a picker or list shows. Unknown
   * ids (deleted resources) may be omitted from the returned map: the caller
   * falls back to showing the id, or marks the entry gone.
   */
  resolve(args: { ids: string[] }): Promise<Map<string, ResolvedResource>>;

  /**
   * Search resources of this type by a free-text query, for the "grant a team
   * access to a resource" picker. Returns at most `limit` items.
   */
  search(args: { query: string; limit: number }): Promise<ResolverSearchResult>;
}

/** What {@link ResourceResolver.search} returns. */
export interface ResolverSearchResult {
  items: ResolvedResource[];
  /**
   * How many resources match in total, when the resolver knows it cheaply (a
   * picker then says "20 of 134, refine your search"). Absent means unknown,
   * never zero.
   */
  total?: number;
}

/** One resolved resource: the id plus how to show it. */
export interface ResolvedResource {
  id: string;
  /** The display name. */
  name: string;
  /** A second line of context (the owning system, the environment). */
  subtitle?: string;
  /** An icon that overrides the resource type's own. */
  icon?: LucideIconName;
  /** Where the resource lives in the app (a frontend route). */
  url?: string;
  /** The resource still exists but is archived / retired. */
  archived?: boolean;
}

/**
 * Registry of {@link ResourceResolver}s keyed by qualified resource type
 * (`{pluginId}.{resource}`, e.g. "catalog.system"). Plugins call `register`
 * in their init; the auth backend reads via `get`.
 */
export class ResourceResolverRegistry {
  /**
   * Resolvers keyed by qualified resource type. `"verify"`: a plugin may only
   * register a resolver for a type in its own namespace; a second resolver for a
   * type throws naming both plugins; an uninstalled plugin's resolvers leave.
   */
  private readonly resolvers = createOwnedRegistry<{
    resourceType: string;
    resolver: ResourceResolver;
  }>({
    name: "core.resourceResolver",
    idMode: "verify",
    idOf: (entry) => entry.resourceType,
  });

  /**
   * Team access inheritance: child types register how they attach to a parent
   * system here (see {@link ResourceInheritanceRegistry}). Hosted on this
   * registry because it is the one shared, in-process, per-type registry every
   * domain plugin and the auth backend already receive.
   */
  readonly inheritance: ResourceInheritanceRegistry;

  /**
   * @param onInheritanceListenerError Reports a links-changed listener that
   *   threw (see {@link ResourceInheritanceRegistry}).
   */
  constructor({
    onInheritanceListenerError,
  }: {
    onInheritanceListenerError?: (args: {
      childType: string;
      error: unknown;
    }) => void;
  } = {}) {
    this.inheritance = new ResourceInheritanceRegistry({
      onListenerError: onInheritanceListenerError,
    });
  }

  /**
   * Register a resolver. Accepts only a branded {@link ResourceType} (a
   * `defineResource(...).type`); a raw string does not compile. Plugins do not
   * call this: `env.registerResource(...).provide({ resolver })` does.
   */
  register({
    resourceType,
    resolver,
    owner,
  }: {
    resourceType: ResourceType;
    resolver: ResourceResolver;
    /** The contributing plugin. */
    owner: { pluginId: string };
  }): void {
    this.resolvers.register({ owner, definition: { resourceType, resolver } });
  }

  get(resourceType: string): ResourceResolver | undefined {
    return this.resolvers.get(resourceType)?.resolver;
  }

  has(resourceType: string): boolean {
    return this.resolvers.has(resourceType);
  }

  resolverTypes(): string[] {
    return this.resolvers.ids();
  }
}

/**
 * Resolve ids to display names only: the common read for a consumer that shows
 * a name and nothing else. Ids the owning plugin did not return are absent.
 */
export async function resourceNamesOf({
  resolver,
  ids,
}: {
  resolver: Pick<ResourceResolver, "resolve">;
  ids: string[];
}): Promise<Map<string, string>> {
  const resolved = await resolver.resolve({ ids });
  return new Map(
    [...resolved].map(([id, resource]) => [id, resource.name] as const),
  );
}

/**
 * Lift a map of id to display name into the {@link ResourceResolver.resolve}
 * result, for a resolver that only knows names.
 */
export function namesToResources({
  names,
}: {
  names: Map<string, string>;
}): Map<string, ResolvedResource> {
  return new Map(
    [...names].map(([id, name]) => [id, { id, name }] as const),
  );
}
