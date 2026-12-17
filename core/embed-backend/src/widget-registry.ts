import type { z } from "zod";
import {
  createExtensionPoint,
  type RpcClient,
} from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";
import {
  widgetDeclarationSchema,
  type WidgetDeclaration,
  type WidgetSurface,
} from "@checkstack/embed-common";

/**
 * The embed widget registry and its typed authoring helper.
 *
 * A domain plugin contributes a widget through {@link widgetExtensionPoint};
 * the embed platform answers `embed.listWidgets` / `embed.resolveWidgetData`
 * from this registry. Modelled on the status-page `defineWidgetType` (plan v2,
 * decision 6): a widget carries a STRICT `dtoSchema` allow-list and a per-viewer
 * server-side `resolve`. The per-system authz check is driven by the entity-link
 * provider's `boundSystemIds` / `readableSystemIds` split (see
 * `resolveWidgetData`), never by a widget-declared binding. The declaration
 * itself (id, surface, layout, dataSource) is the frozen, data-free part; the
 * resolver is never sent to the host.
 */

/**
 * What a widget's `resolve` is handed. The resolver runs server-side AS the
 * viewer: `systemIds` are the Checkstack systems the widget may surface (the
 * intersection of the host entity's links and what the viewer may read, already
 * decided by `decideWidgetDataAccess`), and `rpcClient` is the trusted service
 * client to read their data. `resolve` MUST return only its own `dtoSchema`
 * shape; the platform validates the result before it leaves the backend.
 */
export interface EmbedWidgetResolveContext {
  /** The catalog system ids the widget may surface, in binding order. */
  systemIds: readonly string[];
  /**
   * Trusted SERVICE RPC client. A service principal is exempt from every
   * per-record read filter (team-private incidents, per-kind problem gates, ...),
   * so a widget MUST NOT read record data with it for a viewer. Use
   * {@link userClient}; this one is for reads that are not per-viewer.
   */
  rpcClient: RpcClient;
  /**
   * The viewer's own USER-scoped RPC client: every call is authorized AS the
   * viewer, so the owning plugin's own read filter (RBAC global rule, team
   * grants, private records, per-kind gates) applies exactly as in Checkstack's
   * own UI. Widgets read their data through it and pass `systemIds` only to
   * narrow.
   */
  userClient: RpcClient;
  /** The catalog environment NAME the widget resolves against. */
  environment: string;
  /**
   * The id of {@link environment} when the host's entity-link provider resolved
   * it (an instance widget only; absent when the instance has no environment of
   * that name, in which case no environment narrowing applies).
   */
  environmentId?: string;
  /**
   * The filter the request narrowed an instance widget with (`groupId`,
   * `mineOnly`), so a widget can tell "the whole instance" from a slice (for
   * example to leave out instance-level records that belong to no system).
   */
  filter?: { groupId?: string; mineOnly?: boolean };
  /**
   * Names of the systems in {@link systemIds} (readable by the viewer), supplied
   * by the entity-link provider so a widget can name systems without importing
   * the catalog. Empty when the provider supplies none.
   */
  systemNames: ReadonlyMap<string, string>;
}

/**
 * The ERASED widget the registry stores. Never write one by hand - declare
 * widgets with {@link defineEmbedWidget}, which types `resolve` to `dtoSchema`.
 */
export interface EmbedWidgetDefinition extends WidgetDeclaration {
  /** The public output shape (the allow-list) `resolve` returns. */
  dtoSchema: z.ZodType<unknown>;
  /** Resolve the DTO from the viewer's readable systems. */
  resolve(args: { context: EmbedWidgetResolveContext }): Promise<unknown>;
  /**
   * Whether `resolve` capped its payload (more rows exist than it returned).
   * The platform lifts it into the envelope's `truncated` flag so a host never
   * mistakes a capped list for a complete one.
   */
  isTruncated?(data: unknown): boolean;
}

/** A widget as the registry stores it: the definition plus its qualified id. */
export interface RegisteredWidget extends EmbedWidgetDefinition {
  /** `<pluginId>.<localId>`, the id hosts pass back to `resolveWidgetData`. */
  qualifiedId: string;
  /** The plugin that contributed the widget. */
  ownerPluginId: string;
}

// ---------------------------------------------------------------------------
// Typed authoring: defineEmbedWidget
// ---------------------------------------------------------------------------

/** Marks a definition built by {@link defineEmbedWidget}. */
const embedWidgetBrand = Symbol("embed.widget");

/** An erased widget produced by {@link defineEmbedWidget}. */
export type EmbedWidgetRegistration = EmbedWidgetDefinition & {
  readonly [embedWidgetBrand]: true;
};

/** The typed authoring shape of a widget. `TDto` comes from `dtoSchema`. */
export interface EmbedWidgetSpec<TDto> {
  /** Widget id, qualified as `<pluginId>.<localId>`. */
  id: string;
  surface: WidgetSurface;
  title: string;
  description?: string;
  /** Which host entities the widget applies to (kinds and an optional ref glob). */
  appliesTo: WidgetDeclaration["appliesTo"];
  /**
   * The contract procedure that backs the widget's data, and how the host input
   * maps onto it. Kept as the frozen declaration's provenance field; the actual
   * per-viewer read is {@link resolve}.
   */
  dataSource: WidgetDeclaration["dataSource"];
  layout: WidgetDeclaration["layout"];
  /** The public output shape (the allow-list) `resolve` returns. */
  dtoSchema: z.ZodType<TDto>;
  /** Whose systems the widget surfaces; absent means `viewer`. */
  scope?: WidgetDeclaration["scope"];
  /** See {@link EmbedWidgetDefinition.resolve}. */
  resolve(args: { context: EmbedWidgetResolveContext }): Promise<NoInfer<TDto>>;
  /** See {@link EmbedWidgetDefinition.isTruncated}. */
  isTruncated?(data: NoInfer<TDto>): boolean;
}

/**
 * Declare an embed widget with full typing, and get back the erased
 * {@link EmbedWidgetRegistration} the registry stores. The serializable part is
 * validated with the frozen `widgetDeclarationSchema`, so a widget whose
 * declaration drifts from the contract does not compile or register.
 *
 * ```ts
 * export const healthWidget = defineEmbedWidget({
 *   id: "healthcheck.health",
 *   surface: "entity-card",
 *   title: "Health",
 *   appliesTo: { entityKinds: ["component"] },
 *   dataSource: { procedure: "healthcheck.getBulkSystemHealthStatus", inputMapping: { systemIds: "systemIds" } },
 *   layout: { version: 1, root: { type: "statusDot", tone: "success" } },
 *   dtoSchema: z.object({ status: z.string() }),
 *   async resolve({ context }) { ... },
 * });
 * ```
 */
export function defineEmbedWidget<TDto>(
  spec: EmbedWidgetSpec<TDto>,
): EmbedWidgetRegistration {
  const {
    dtoSchema,
    resolve,
    isTruncated,
    ...declaration
  } = spec;
  // The serializable declaration must satisfy the frozen contract.
  widgetDeclarationSchema.parse(declaration);
  return {
    ...declaration,
    [embedWidgetBrand]: true,
    dtoSchema: dtoSchema as z.ZodType<unknown>,
    resolve: async ({ context }) => resolve({ context }),
    ...(isTruncated === undefined
      ? {}
      : { isTruncated: (data: unknown) => isTruncated(data as never) }),
  };
}

export interface WidgetRegistry {
  /** Register a widget built with {@link defineEmbedWidget}. */
  register(registration: EmbedWidgetRegistration, plugin: PluginMetadata): void;
  /** Every registered widget. */
  list(): RegisteredWidget[];
  /** One widget by its qualified id. */
  get(qualifiedId: string): RegisteredWidget | undefined;
}

/** Create the pod-local widget registry the platform reads. */
export function createWidgetRegistry(): WidgetRegistry {
  const widgets = new Map<string, RegisteredWidget>();
  return {
    register(registration, plugin) {
      const qualifiedId = registration.id.includes(".")
        ? registration.id
        : `${plugin.pluginId}.${registration.id}`;
      widgets.set(qualifiedId, {
        ...registration,
        qualifiedId,
        ownerPluginId: plugin.pluginId,
      });
    },
    list() {
      return [...widgets.values()];
    },
    get(qualifiedId) {
      return widgets.get(qualifiedId);
    },
  };
}

/** The handle a contributing plugin receives from {@link widgetExtensionPoint}. */
export interface WidgetExtensionPoint {
  /** Contribute a widget built with {@link defineEmbedWidget}. */
  register(registration: EmbedWidgetRegistration): void;
}

/**
 * Extension point so any plugin can contribute a widget to the embed platform.
 * The platform owns the point; domain plugins (health checks, problems,
 * incidents, maintenance, SLOs, dashboards, ...) supply the declarations. See
 * `.claude/rules/dependencies.md`.
 */
export const widgetExtensionPoint =
  createExtensionPoint<WidgetExtensionPoint>("embed.widget");
