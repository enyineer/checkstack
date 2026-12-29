import { pluginError } from "@checkstack/common/host";
import type { InheritanceKind, ResourceType } from "@checkstack/common";
import { createOwnedRegistry } from "./owned-registry";

/**
 * Team access inheritance: teams own systems, and the things attached to a
 * system follow the team's role on it.
 *
 * A DOMAIN plugin that owns a child resource type (incidents, maintenances,
 * health checks, SLOs, ...) registers one {@link ResourceInheritanceEdge} naming
 * the type, its parent system type, the kind of child, and two batch lookups
 * over the plugin's own link table. The auth backend stays free of domain
 * imports: it only consults this registry while deciding access, so a child's
 * access is "a direct grant on the child OR the team's role on its linked
 * system(s)" without auth knowing what an incident is.
 *
 * Like the resolver registry, this is an in-process registry: every pod loads
 * all plugins and builds an identical registry, so a decision is deterministic
 * on every pod. The LINKS themselves live in the owning plugin's tables and are
 * read from the shared database on every decision (no pod-local cache), so a
 * link change is visible on every pod at once. The one cached derivative - the
 * anonymous privacy filter's per-type private-id set - is invalidated through
 * {@link ResourceInheritanceRegistry.linksChanged}.
 */
export interface ResourceInheritanceEdge {
  /** The child resource type, e.g. `incident.incident` (a `defineResource(...).type`). */
  childType: ResourceType;
  /**
   * Qualified parent type the child attaches to. Always `catalog.system` today.
   * A plain string because a platform package that wants to inherit through
   * systems cannot import the catalog (see `dependencies.md`).
   */
  parentType: string;
  /**
   * `operational`: records people act on (incidents, maintenances,
   * acknowledgements). A role satisfying the action on ANY linked system
   * satisfies it on the child. `configuration`: things that define monitoring
   * (checks, SLOs, streams, automations, dashboards). Reading needs ANY linked
   * system; operating and managing need EVERY linked system.
   */
  kind: InheritanceKind;
  /**
   * The linked parent ids of each child. ONE set-based query for all ids. A
   * child with no link may be absent from the map (it then inherits nothing and
   * is governed by its direct grants only). Must read the plugin's committed
   * data, never a pod-local copy.
   */
  parentsOf(args: { childIds: string[] }): Promise<Map<string, string[]>>;
  /**
   * The inverse of {@link parentsOf}: the child ids linked to each parent. ONE
   * set-based query. Backs enumeration ("everything attached to the systems my
   * team owns") and the anonymous privacy filter.
   */
  childrenOf(args: { parentIds: string[] }): Promise<Map<string, string[]>>;
  /**
   * Set when a child also reaches parents through something the PARENT's plugin
   * edits (a status page shows the systems of a group), so its links change
   * without a write to the child. See {@link ContainerLinks}.
   */
  viaContainers?: ContainerLinks;
}

/** What parents are grouped by: `{ type: "catalog.group", id }`. */
export interface ParentContainer {
  /** Qualified resource type. */
  type: string;
  id: string;
}

/** The half of an edge whose links follow the parent's own containers. */
export interface ContainerLinks {
  /**
   * The children that would have no parent left when `parentIds` leave
   * `container`, read from the stored state before that edit. Naming a child
   * that keeps a parent is allowed; missing one that does not is not.
   */
  childrenLosingLinks(args: {
    container: ParentContainer;
    parentIds: string[];
  }): Promise<string[]>;
  /** Drop cached links: a container gained or lost parents. */
  forgetLinks(): Promise<void>;
}

/** Listener notified when the parent links of a child type changed. */
export type InheritanceLinksListener = (args: {
  childType: string;
}) => void | Promise<void>;

/** Asked before a child loses its last parent link; throwing stops the edit. */
export type LastLinkRemovalListener = (args: {
  childType: string;
  childId: string;
}) => Promise<void>;

/**
 * Registry of {@link ResourceInheritanceEdge}s keyed by child type. Domain
 * plugins call {@link register} in their init; the auth backend reads via
 * {@link get} / {@link childTypesOf} and subscribes to link changes.
 */
export class ResourceInheritanceRegistry {
  /**
   * @param onListenerError Reports a links-changed listener that threw. The
   *   contributor's mutation never fails for it (the cached entry still expires
   *   on its TTL), but the failure is surfaced, never swallowed.
   */
  constructor({
    onListenerError,
  }: {
    onListenerError?: (args: { childType: string; error: unknown }) => void;
  } = {}) {
    this.onListenerError = onListenerError;
  }

  private readonly onListenerError:
    ((args: { childType: string; error: unknown }) => void) | undefined;

  /**
   * Edges keyed by child type. `"verify"`: a plugin may only register an edge
   * for a type in its own namespace; a second edge for a type throws naming both
   * plugins; an uninstalled plugin's edges leave.
   */
  private readonly edges = createOwnedRegistry<ResourceInheritanceEdge>({
    name: "core.resourceInheritance",
    idMode: "verify",
    idOf: (edge) => edge.childType,
  });
  private readonly listeners = new Set<InheritanceLinksListener>();
  private readonly lastLinkListeners = new Set<LastLinkRemovalListener>();

  /**
   * Register the edge of a child type. Registering a type twice throws. A type
   * cannot be its own parent.
   */
  register({
    edge,
    owner,
  }: {
    edge: ResourceInheritanceEdge;
    /** The contributing plugin. */
    owner: { pluginId: string };
  }): void {
    if (edge.childType === edge.parentType) {
      throw pluginError({ code: "CSP413", message: `Inheritance edge "${edge.childType}" cannot be its own parent.` });
    }
    this.edges.register({ owner, definition: edge });
  }

  /** The edge of a child type, if it inherits through a parent. */
  get(childType: string): ResourceInheritanceEdge | undefined {
    return this.edges.get(childType);
  }

  /** Whether `childType` inherits access through a parent. */
  has(childType: string): boolean {
    return this.edges.has(childType);
  }

  /** Every registered edge. */
  list(): ResourceInheritanceEdge[] {
    return this.edges.list();
  }

  /** The child types that attach to `parentType`. */
  childTypesOf(parentType: string): string[] {
    return this.list()
      .filter((e) => e.parentType === parentType)
      .map((e) => e.childType);
  }

  /**
   * Subscribe to link changes (the auth backend drops the cached private-id
   * set and the cached team read sets of the child type). Returns an
   * unsubscribe function.
   */
  onLinksChanged(listener: InheritanceLinksListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Be asked before a child loses its LAST parent link (the auth backend writes
   * the child's privacy and teams onto it). Returns an unsubscribe function.
   */
  onLastLinkRemoval(listener: LastLinkRemovalListener): () => void {
    this.lastLinkListeners.add(listener);
    return () => {
      this.lastLinkListeners.delete(listener);
    };
  }

  /**
   * CONTRACT FOR CONTRIBUTORS: call this BEFORE an edit that removes parent
   * links of an existing child, while the old links are still stored, with every
   * parent it will have afterwards. A child can be private, and reachable for
   * its teams, only through its parents; when none is left, that is written onto
   * the child itself first.
   *
   * Unlike {@link linksChanged} this THROWS when it fails: do not remove the
   * links then, or a private child would become visible to everybody.
   */
  async beforeLinksChange({
    childType,
    childId,
    parentIds,
  }: {
    childType: string;
    childId: string;
    parentIds: readonly string[];
  }): Promise<void> {
    if (parentIds.length > 0) return;
    for (const listener of this.lastLinkListeners) {
      await listener({ childType, childId });
    }
  }

  /**
   * CONTRACT FOR THE PARENT'S PLUGIN: call this BEFORE parents leave a
   * container (a system leaves a group). A child that would lose its last
   * parent by it gets what {@link beforeLinksChange} gives one that is edited
   * itself. THROWS when it fails: do not write the edit then.
   */
  async beforeParentsLeave({
    parentType,
    container,
    parentIds,
  }: {
    parentType: string;
    container: ParentContainer;
    parentIds: string[];
  }): Promise<void> {
    if (parentIds.length === 0) return;
    for (const { childType, viaContainers } of this.followers(parentType)) {
      const childIds = await viaContainers.childrenLosingLinks({
        container,
        parentIds,
      });
      for (const childId of childIds) {
        await this.beforeLinksChange({ childType, childId, parentIds: [] });
      }
    }
  }

  /**
   * CONTRACT FOR THE PARENT'S PLUGIN: call this after a committed change to what
   * a container holds. The children that follow it read their links anew; a
   * failure is reported and never throws here.
   */
  async parentsRegrouped({ parentType }: { parentType: string }): Promise<void> {
    for (const { childType, viaContainers } of this.followers(parentType)) {
      try {
        await viaContainers.forgetLinks();
      } catch (error) {
        this.onListenerError?.({ childType, error });
      }
      await this.linksChanged({ childType });
    }
  }

  private followers(parentType: string) {
    return this.list().flatMap(({ parentType: type, childType, viaContainers }) =>
      type === parentType && viaContainers ? [{ childType, viaContainers }] : [],
    );
  }

  /**
   * CONTRACT FOR CONTRIBUTORS: call this after every committed change to the
   * parent links of a child type - a child created with links, its links edited,
   * or the child deleted. It invalidates the derived data the auth backend
   * caches per child type (the anonymous privacy filter), cluster-wide through
   * the shared cache. Awaiting is optional but recommended so a failed
   * invalidation surfaces; a listener error never throws here.
   */
  async linksChanged({ childType }: { childType: string }): Promise<void> {
    await Promise.all(
      [...this.listeners].map(async (listener) => {
        try {
          await listener({ childType });
        } catch (error) {
          // A failing listener must not fail the contributor's mutation; the
          // cached entry still expires on its TTL. It is reported, not hidden.
          this.onListenerError?.({ childType, error });
        }
      }),
    );
  }
}
