import { pluginMetadata } from "./plugin-metadata";
import { createSlot, type RpcApi, type SlotOrdering } from "@checkstack/frontend-api";
import type { EntityRefKind } from "./entity-ref";

/** Generic context the automation pages hand a contributed link factory. */
export interface AutomationEntityLinkContext {
  /**
   * The generic RPC api. A contributor scopes it to its own plugin with
   * `rpcApi.forPlugin(MyApi)` and calls its own read procedures (as the
   * signed-in user, so only what they may read resolves).
   */
  rpcApi: RpcApi;
}

/** A resolved entity reference: its display name and in-app link. */
export interface AutomationEntityLink {
  /** Display name, e.g. the system's name. */
  label: string;
  /** In-app path of the entity's page, built with `resolveRoute`. */
  href: string;
}

/**
 * Resolves entity ids of one kind to links. Ids that are not entities of the
 * kind (or that the caller cannot read) are simply absent from the result, so
 * a consumer can pass any candidate ids (e.g. artifact keys, which are usually
 * but not always a system id) and fall back to the raw value.
 */
export type AutomationEntityLinkResolver = (
  ids: readonly string[],
) => Promise<Record<string, AutomationEntityLink>>;

/** Slot metadata: link resolvers per entity kind, from the owning plugin. */
export interface AutomationEntityLinkMetadata extends SlotOrdering {
  buildLinkResolvers: (
    ctx: AutomationEntityLinkContext,
  ) => Partial<Record<EntityRefKind, AutomationEntityLinkResolver>>;
}

/**
 * Contribution point for showing entity references (artifact keys, run
 * subjects) as named links on automation pages.
 *
 * Automation is a platform plugin and must not import the catalog: the plugin
 * that owns an entity kind (catalog for `catalog.system`) contributes the
 * resolver here, so the Artifacts tab can show "checkout-api" linking to the
 * system page instead of a raw id. With no contribution the raw id is shown.
 * The extension has no component; contributors use `ext.metadata(...)`.
 */
export const AutomationEntityLinkSlot = createSlot<
  undefined,
  AutomationEntityLinkMetadata
>({ plugin: pluginMetadata, id: "entity-links" });
