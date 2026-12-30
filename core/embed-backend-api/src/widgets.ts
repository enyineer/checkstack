import type { z } from "zod";
import { createExtensionPoint, type RpcClient } from "@checkstack/backend-api";
import {
  declaredId,
  resolveText,
  type DeclaringPlugin,
  type Text,
} from "@checkstack/common";
import {
  widgetDeclarationSchema,
  type WidgetDeclaration,
  type WidgetSurface,
  pluginMetadata,
} from "@checkstack/embed-common";

/**
 * The embed widget contract: the typed authoring helper and the extension point
 * a domain plugin contributes widgets through. The registry that stores them
 * lives in `@checkstack/embed-backend`.
 *
 * A widget carries a STRICT `dtoSchema` allow-list and a per-viewer server-side
 * `resolve`. The per-subject authz check is driven by the entity-link
 * provider's `subjects` (bound vs readable), never by a widget-declared
 * binding. The declaration itself (id, surface, layout) is the frozen,
 * data-free part; the resolver is never sent to the host.
 */

/** The principal a widget resolves for. Absent for an unauthenticated caller. */
export interface EmbedWidgetPrincipal {
  type: "user" | "application" | "service";
  id: string;
}

/**
 * What a widget's `resolve` is handed. The resolver runs server-side AS the
 * viewer: `systemIds` are the Checkstack subjects the widget may surface (the
 * intersection of the host entity's links and what the viewer may read, already
 * decided by `decideWidgetDataAccess`), and `rpcClient` is the trusted service
 * client to read their data. `resolve` MUST return only its own `dtoSchema`
 * shape; the platform validates the result before it leaves the backend.
 */
export interface EmbedWidgetResolveContext {
  /** The ids of the subjects (catalog systems) the widget may surface, in binding order. */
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
   * Names of the subjects in {@link systemIds} (readable by the viewer),
   * supplied by the entity-link provider so a widget can name them without
   * importing the catalog. Empty when the provider supplies none.
   */
  systemNames: ReadonlyMap<string, string>;
  /** The viewer's preferred locale (BCP 47 tag), from the request. */
  locale: string;
  /** Aborted when the host disconnects; long reads should honor it. */
  signal?: AbortSignal;
  /** Who the widget resolves for; absent for an unauthenticated caller. */
  principal?: EmbedWidgetPrincipal;
}

/**
 * The ERASED widget the registry stores. Never write one by hand - declare
 * widgets with {@link defineEmbedWidget}, which types `resolve` to `dtoSchema`.
 */
export interface EmbedWidgetDefinition extends Omit<
  WidgetDeclaration,
  "title" | "description"
> {
  /**
   * Display name; a `Text` so it can be translated. Hosts receive it resolved,
   * as the declaration's `title`.
   */
  label: Text;
  description?: Text;
  /** The public output shape (the allow-list) `resolve` returns. */
  dtoSchema: z.ZodType<unknown>;
  /**
   * The version of the `dtoSchema` shape. Hosts (for example Backstage) are
   * external consumers of the envelope payload, so a shape change bumps this and
   * the envelope carries it as `dtoVersion`. Defaults to 1.
   */
  dtoVersion: number;
  /**
   * True for a widget whose data belongs to no system: no entity is resolved
   * and no system is checked. `resolve` gets an empty `systemIds` and MUST read
   * with `userClient`. Only a signed-in user or application gets it. Never sent
   * to the host.
   */
  viewerScoped?: boolean;
  /** Resolve the DTO from the viewer's readable subjects. */
  resolve(args: { context: EmbedWidgetResolveContext }): Promise<unknown>;
  /**
   * Whether `resolve` capped its payload (more rows exist than it returned).
   * The platform lifts it into the envelope's `truncated` flag so a host never
   * mistakes a capped list for a complete one.
   */
  isTruncated?(data: unknown): boolean;
}

/** Marks a definition built by {@link defineEmbedWidget}. */
const embedWidgetBrand = Symbol.for("checkstack.embed.widget");

/** An erased widget produced by {@link defineEmbedWidget}. */
export type EmbedWidgetRegistration = EmbedWidgetDefinition & {
  readonly [embedWidgetBrand]: true;
};

/** The typed authoring shape of a widget. `TDto` comes from `dtoSchema`. */
export interface EmbedWidgetSpec<TDto> {
  /** The contributing plugin (its `pluginMetadata`). */
  plugin: DeclaringPlugin;
  /** Id within the plugin; the widget id is `<pluginId>.<id>`. */
  id: string;
  surface: WidgetSurface;
  label: Text;
  description?: Text;
  /** Which host entities the widget applies to (kinds and an optional ref glob). */
  appliesTo: WidgetDeclaration["appliesTo"];
  /**
   * OPTIONAL provenance: the contract procedure that backs the widget's data.
   * The actual per-viewer read is {@link resolve}; this is documentation for
   * hosts and tools and is never executed.
   */
  dataSource?: WidgetDeclaration["dataSource"];
  layout: WidgetDeclaration["layout"];
  /** The public output shape (the allow-list) `resolve` returns. */
  dtoSchema: z.ZodType<TDto>;
  /** Version of the `dtoSchema` shape; bump on a payload change. Defaults to 1. */
  dtoVersion?: number;
  /** Whose systems the widget surfaces; absent means `viewer`. */
  scope?: WidgetDeclaration["scope"];
  /** See {@link EmbedWidgetDefinition.viewerScoped}. */
  viewerScoped?: boolean;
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
 *   plugin: pluginMetadata,
 *   id: "health", // -> "healthcheck.health"
 *   surface: "entity-card",
 *   label: "Health",
 *   appliesTo: { entityKinds: ["component"] },
 *   layout: { version: 1, root: { type: "statusDot", tone: "success" } },
 *   dtoSchema: z.object({ status: z.string() }),
 *   async resolve() {
 *     return { status: "Healthy" };
 *   },
 * });
 * ```
 */
export function defineEmbedWidget<TDto>(
  spec: EmbedWidgetSpec<TDto>,
): EmbedWidgetRegistration {
  const { plugin, id, dtoSchema, dtoVersion, resolve, isTruncated, ...rest } = spec;
  const declaration = {
    ...rest,
    id: declaredId({ plugin, id, what: "defineEmbedWidget" }),
  };
  // The serializable declaration must satisfy the frozen contract.
  const { label, ...served } = declaration;
  widgetDeclarationSchema.parse({
    ...served,
    title: resolveText(label),
    ...(declaration.description === undefined
      ? {}
      : { description: resolveText(declaration.description) }),
  });
  return {
    ...declaration,
    [embedWidgetBrand]: true,
    dtoSchema: dtoSchema as z.ZodType<unknown>,
    dtoVersion: dtoVersion ?? 1,
    resolve: async ({ context }) => resolve({ context }),
    ...(isTruncated === undefined
      ? {}
      : { isTruncated: (data: unknown) => isTruncated(data as never) }),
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
 * incidents, maintenance, SLOs, dashboards, ...) supply the declarations. A
 * widget id must be qualified by the contributing plugin (`<pluginId>.<id>`);
 * a duplicate id throws naming both plugins.
 */
export const widgetExtensionPoint = createExtensionPoint<WidgetExtensionPoint>({
  plugin: pluginMetadata,
  id: "widget",
    contributions: { register: { ids: "qualified" } },
  description: "Extension point so any plugin can contribute a widget to the embed platform.",
  since: "1.0.0",
});
