import { pluginMetadata } from "@checkstack/embed-common";
import { createExtensionPoint, type RpcClient } from "@checkstack/backend-api";
import type { Text } from "@checkstack/common";
import type {
  EntityLink,
  WidgetFilter,
  WidgetScope,
  WidgetSurface,
} from "@checkstack/embed-common";

/**
 * The entity-link provider extension point.
 *
 * `embed.resolveEntityLinks` (frozen contract) is served by the embed platform,
 * but resolving a HOST entity ref (e.g. a Backstage ref `component:default/x`)
 * to Checkstack subjects is HOST-specific glue that must not live in the
 * platform package (`.claude/rules/dependencies.md`). The platform therefore
 * owns this point and the procedures; the host plugin (Backstage) contributes a
 * provider. The provider is handed a USER-scoped RPC client (it forwards the
 * caller's auth) so it can read the catalog AS the caller, and it must scope
 * every returned link to what the caller may read ("suggestions only show
 * systems you can read").
 */
export interface EntityLinkResolveArgs {
  /** The host entity refs to resolve, from `resolveEntityLinks` (opaque, host-defined format). */
  entityRefs: readonly string[];
  /**
   * The widget surface the resolution is for, when it is a `resolveWidgetData`
   * call. A `home` surface is NOT entity-scoped: the host passes the viewer's
   * own user ref, and the provider resolves the viewer's subjects from their
   * Checkstack identity instead of the component links. Absent for
   * `resolveEntityLinks`.
   */
  surface?: WidgetSurface;
  /**
   * `instance` for an instance-scope widget: the provider resolves EVERY subject
   * the caller may read as `readable`, and marks the `filter`-narrowed subset as
   * `bound`. Absent or `viewer` keeps the entity / "my subjects" semantics.
   */
  scope?: WidgetScope;
  /** The optional narrowing of an instance-scope widget (never widens access). */
  filter?: WidgetFilter;
  /** The catalog environment to resolve against. */
  environment: string;
  /** A user-scoped RPC client: reads as the caller, so its catalog reads are gated. */
  userClient: RpcClient;
  /** A trusted service RPC client, for reads that are not per-viewer. */
  rpcClient: RpcClient;
}

/**
 * One Checkstack subject a host entity resolved to. `type` is the qualified
 * resource type (e.g. `catalog.system`); the platform never interprets it, it
 * only splits subjects into bound vs readable so "not linked" can be told from
 * "no readable subject" without importing the owning domain plugin.
 */
export interface EntitySubject {
  /** Qualified resource type of the subject. */
  type: string;
  id: string;
  /** Display name, supplied only for subjects the caller may read. */
  name?: string;
  /**
   * Whether the entity refs (after any filter / environment narrowing) are bound
   * to the subject. An instance-scope resolution lists every readable subject
   * and marks only the filter-narrowed subset bound.
   */
  bound: boolean;
  /** Whether the caller may read the subject. */
  readable: boolean;
}

/**
 * The provider's answer. `links` are scoped to what the caller may read (this
 * is exactly what `embed.resolveEntityLinks` returns). `subjects` lists every
 * subject the entity refs link to and every subject the caller may read, each
 * flagged `bound` and `readable`; it
 * feeds the handler-enforced access decision in `resolveWidgetData`.
 */
export interface EntityLinkResolution {
  /** The links the caller may see, with provenance. */
  links: EntityLink[];
  /** Every bound subject (before readability filtering) and every readable subject. */
  subjects: EntitySubject[];
  /**
   * The id of the catalog environment the request's `environment` name resolved
   * to, when the provider could resolve it (instance scope). When set, the
   * provider has ALREADY narrowed `subjects` to that environment.
   */
  environmentId?: string;
}

/** One provider of host-entity-to-subject links (annotations, imports, suggestions). */
export interface EntityLinkProvider {
  /**
   * A local provider id (e.g. "backstage"); the registry qualifies it as
   * `<pluginId>.<id>`, so it cannot collide with another plugin's provider.
   */
  id: string;
  /** What people call the provider ("Backstage"), shown wherever its links are attributed. */
  label: Text;
  /** Resolve the links for the given host entity refs, scoped to the caller. */
  resolve(args: EntityLinkResolveArgs): Promise<EntityLinkResolution>;
  /**
   * A deep link into Checkstack for a resolved subject (else the subject list),
   * built from the owning plugin's route data. The platform owns the "Open in
   * Checkstack" envelope but must not import the owning plugin (dependencies
   * flow specific to general), so the domain provider supplies the URL.
   */
  openUrl(args: {
    subject?: { type: string; id: string };
  }): Promise<{ url: string }>;
}

/** The handle a host plugin receives from {@link entityLinkProviderExtensionPoint}. */
export interface EntityLinkProviderExtensionPoint {
  /** Contribute an entity-link provider. */
  register(provider: EntityLinkProvider): void;
}

/** Extension point so a host plugin can resolve its entity refs to subjects. */
export const entityLinkProviderExtensionPoint =
  createExtensionPoint<EntityLinkProviderExtensionPoint>({
    plugin: pluginMetadata,
    id: "entityLink",
    contributions: { register: { ids: "local" } },
    description: "Extension point so a host plugin can resolve its entity refs to subjects.",
    since: "1.0.0",
  });
