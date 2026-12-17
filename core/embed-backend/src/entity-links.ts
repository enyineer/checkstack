import { createExtensionPoint, type RpcClient } from "@checkstack/backend-api";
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
 * to Checkstack systems is HOST-specific glue that must not live in the
 * platform package (`.claude/rules/dependencies.md`). The platform therefore
 * owns this point and the procedures; the host plugin (Backstage) contributes a
 * provider. The provider is handed a USER-scoped RPC client (it forwards the
 * caller's auth) so it can read the catalog AS the caller, and it must scope
 * every returned link to what the caller may read (v5: "suggestions only show
 * systems you can read").
 */
export interface EntityLinkResolveArgs {
  /** The host entity refs to resolve, from `resolveEntityLinks`. */
  entityRefs: readonly string[];
  /**
   * The widget surface the resolution is for, when it is a `resolveWidgetData`
   * call. A `home` surface is NOT entity-scoped: the host passes the viewer's
   * own user ref, and the provider resolves the viewer's systems from their
   * Checkstack identity instead of the component links. Absent for
   * `resolveEntityLinks`.
   */
  surface?: WidgetSurface;
  /**
   * `instance` for an instance-scope widget: the provider resolves EVERY system
   * the caller may read into `readableSystemIds`, and the `filter`-narrowed
   * subset into `boundSystemIds`. Absent or `viewer` keeps the entity / "my
   * systems" semantics.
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
 * The provider's answer. `links` are scoped to what the caller may read (this
 * is exactly what `embed.resolveEntityLinks` returns). `boundSystemIds` and
 * `readableSystemIds` feed the handler-enforced `decideWidgetDataAccess` in
 * `resolveWidgetData`, so the platform never imports the catalog to tell
 * "not-linked" from "no-readable-system".
 */
export interface EntityLinkResolution {
  /** The links the caller may see, with provenance. */
  links: EntityLink[];
  /** Every catalog system id the entity refs link to, before readability filtering. */
  boundSystemIds: string[];
  /** The subset of `boundSystemIds` the caller may read. */
  readableSystemIds: string[];
  /**
   * The id of the catalog environment the request's `environment` name resolved
   * to, when the provider could resolve it (instance scope). When set, the
   * provider has ALREADY narrowed `boundSystemIds` to that environment's systems.
   */
  environmentId?: string;
  /** Names of the readable systems by id, so widgets can name them. */
  systemNames?: Record<string, string>;
}

/** One provider of host-entity-to-system links (annotations, imports, suggestions). */
export interface EntityLinkProvider {
  /** A stable provider id (e.g. "backstage"), for diagnostics. */
  id: string;
  /** Resolve the links for the given host entity refs, scoped to the caller. */
  resolve(args: EntityLinkResolveArgs): Promise<EntityLinkResolution>;
  /**
   * A deep link into Checkstack for a resolved system (else the systems list),
   * built from the catalog's route data. The platform owns the "Open in
   * Checkstack" envelope but must not import the catalog (dependencies flow
   * specific to general), so the domain provider supplies the URL.
   */
  urlFor(args: { systemId?: string }): string;
}

/** The handle a host plugin receives from {@link entityLinkProviderExtensionPoint}. */
export interface EntityLinkProviderExtensionPoint {
  /** Contribute an entity-link provider. */
  register(provider: EntityLinkProvider): void;
}

/** Extension point so a host plugin can resolve its entity refs to systems. */
export const entityLinkProviderExtensionPoint =
  createExtensionPoint<EntityLinkProviderExtensionPoint>("embed.entityLink");
