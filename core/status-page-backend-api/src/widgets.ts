import { pluginMetadata } from "@checkstack/status-page-common";
import { z } from "zod";
import { createExtensionPoint, type RpcClient } from "@checkstack/backend-api";
import { type Versioned } from "@checkstack/common";
import type { RegistryDefinition, Text } from "@checkstack/common";

/**
 * Extensible registry of status-page WIDGET TYPES. Mirrors the automation action
 * registry: a widget type carries a config schema (what the builder edits), a
 * public DTO schema (the field allow-list the public surface receives), a
 * declaration of which resources it binds (for edit-time authz + publish audit),
 * and a `resolvePublic` that turns a config into the public DTO.
 *
 * SECURITY: `resolvePublic` runs with the TRUSTED service `rpcClient` (so it can
 * read the bound resources regardless of the anonymous caller's grants), but it
 * MUST emit only its `dtoSchema` shape — never the source resource's internal
 * config, ids, or `createdBy`. The service validates the returned value against
 * `dtoSchema` before it leaves the backend, so a resolver bug fails closed.
 */

export interface WidgetResolveContext {
  /** Trusted service RPC client for reading bound resources' public-safe data. */
  rpcClient: RpcClient;
  /**
   * Per-page-resolve memoization. A resolver wraps an expensive read (e.g. the
   * full catalog, which has no fetch-by-ids endpoint) in `cache({ key, loader })`
   * so many widgets on one page share a single fetch instead of O(widgets) scans
   * per public hit. Keys are resolver-chosen and scoped to a single resolve.
   */
  cache<T>(args: { key: string; loader: () => Promise<T> }): Promise<T>;
  /** The visitor's preferred locale (BCP 47 tag), from the request; `en` when unknown. */
  locale: string;
  /** The instant this resolve started; every widget of one page agrees on "now". */
  now: Date;
  /** Aborted when the visitor disconnects; long reads should honor it. */
  signal?: AbortSignal;
  /**
   * The catalog ENVIRONMENT ids this page publishes, or undefined/empty for "all
   * environments" (the backward-compatible default). OPAQUE to status-page-backend
   * (it never interprets these strings): a domain widget contributor resolves them
   * to systems via the catalog and omits status / events / uptime for systems that
   * belong to NONE of the selected environments. Threaded identically into
   * `resolvePublic`, `resolveScopedSystems`, and `resolveScopedSystemsDetailed`,
   * so what a page shows, offers for subscription, and emails about all agree.
   */
  publishedEnvironmentIds?: string[];
  /**
   * The PUBLIC name of each system the PAGE names anywhere (system id -> label),
   * gathered from every block whose widget declares
   * {@link StatusWidgetType.publicSystemLabels} (every built-in block with a
   * label for a system does). A widget that prints a system name (incident and
   * maintenance feeds) uses it BEFORE the catalog name, so one system never
   * reads "Checkout" in one block and its internal slug in another. Undefined
   * when the context was built without the page layout.
   */
  publicSystemLabels?: Readonly<Record<string, string>>;
}

/**
 * What a widget binds to: `"none"` (binds nothing, e.g. content widgets) or a
 * kind the contributing plugin defines (`"system"`, `"systems"`, `"group"`,
 * `"stream"`, ...). The platform never interprets a kind other than `"none"`;
 * it only echoes it so the builder can pick a matching resource picker.
 */
export type WidgetBindingKind = string;

/** The binding of a widget that binds no resource. */
export const NO_WIDGET_BINDING = "none";

/**
 * The subscriber notification CATEGORY a widget feeds. Declared by the plugin
 * that owns the notifications (its plugin id is the notification's
 * `sourcePluginId`), so the platform keeps no closed list of categories. The
 * registry qualifies the id as `<ownerPluginId>.<id>`; that qualified id is what
 * subscribers store.
 */
export interface WidgetSubscriptionCategory {
  /** Local id, qualified by the registry with the contributing plugin id. */
  id: string;
  /** Short, non-technical label for the public subscribe form and the admin list. */
  label: Text;
  /** Whether a new subscription opts into the category by default. Defaults to `true`. */
  defaultEnabled?: boolean;
  /**
   * The message public subscribers get when the plugin's own notification is
   * written for signed-in people (it names checks, hosts or failures). It is
   * built from what the page shows anyway, and the notification's own title,
   * body and link are not used. Omit it only when every text the plugin sends
   * is written for the public, like an incident update.
   */
  publicMessage?(args: WidgetPublicMessageArgs): { title: string; body: string };
}

/** What a {@link WidgetSubscriptionCategory.publicMessage} is built from. */
export interface WidgetPublicMessageArgs {
  /** The system's public name on this page. */
  systemName: string;
  /** What changed for the system. */
  status: "healthy" | "degraded" | "unhealthy";
}

/** A resource a widget binds to, for edit-time access checks + publish audit. */
export interface BoundResource {
  /** Qualified resource type, e.g. "catalog.system". */
  resourceType: string;
  resourceId: string;
}

/**
 * The ERASED widget type the registry stores: every handler takes the stored
 * config as `unknown`. Never write one by hand - declare widgets with
 * {@link defineWidgetType}, which parses the config with the widget's own
 * `config` before calling the typed handlers.
 */
export interface WidgetTypeDefinition extends RegistryDefinition<unknown> {
  /** Local id (qualified with the registering plugin id, e.g. "banner"). */
  id: string;
  /** Short description for the builder and agents; a `Text` so it can be translated. */
  description: Text;
  /** Builder palette group key, e.g. `"Content"` (the registry-wide grouping key of `RegistryDefinition.category`). */
  category: string;
  /** What the widget binds, see {@link WidgetBindingKind}. */
  binding: WidgetBindingKind;
  /**
   * The npm package of the FRONTEND plugin that ships this widget's renderer,
   * when it is NOT bundled into the status-page frontend (i.e. a third-party
   * widget). Built-in widgets omit it. Used only to tell the minimal
   * custom-domain public bundle which renderer remote to load for a page that
   * uses this widget; it is never required for the in-app `/statuspage/view/<slug>` page.
   */
  rendererRemote?: string;
  /**
   * The config IS the public data (content widgets whose `resolvePublic`
   * returns the config), so the builder previews the block from its config.
   */
  previewFromConfig?: boolean;
  /**
   * OPTIONAL: a complete, valid example config served to agents by
   * `listWidgetTypes` (`exampleConfig`). Write resource ids as
   * `resourceIdPlaceholder(type)` strings. Omit it to derive one from the
   * config schema (its defaults, required fields and resource placeholders).
   */
  example?: Record<string, unknown>;
  /**
   * Validates + defaults the stored config (`RegistryDefinition.config`). Page
   * layouts store a block's config without a version, so it is read as version 1
   * and migrated forward by {@link defineWidgetType} before any handler runs.
   */
  config: Versioned<unknown>;
  /** The public output shape (the allow-list). */
  dtoSchema: z.ZodType<unknown>;
  /**
   * The version of the `dtoSchema` shape. Public status-page JSON is consumed
   * by other frontends and custom-domain bundles, so a shape change bumps this
   * and every resolved block carries it as `dtoVersion`. Defaults to 1.
   */
  dtoVersion: number;
  /** Resources this config references (drives edit-time authz + audit). */
  boundResources(config: unknown): BoundResource[];
  /** Resolve the public DTO from a config using trusted reads. */
  resolvePublic(args: {
    config: unknown;
    ctx: WidgetResolveContext;
  }): Promise<unknown>;
  /**
   * OPTIONAL: full public-safe detail for ONE item (`id`) this widget surfaces,
   * for the dedicated detail page. Unlike {@link resolvePublic} - which caps the
   * update timeline to the block's `maxUpdates` for the summary block and omits
   * long-form fields - this returns the item with ALL its updates and its
   * description. The service only calls it AFTER the item is confirmed surfaced
   * by the page's block (the same anti-enumeration gate), so it widens no
   * surface. The returned value is validated against a single item of the
   * widget's own DTO shape, so it fails closed just like `resolvePublic`. Return
   * null when `id` is not one this config surfaces. Omit for widgets with no
   * per-item detail page.
   */
  resolveDetail?(args: {
    id: string;
    config: unknown;
    ctx: WidgetResolveContext;
  }): Promise<unknown | null>;
  /**
   * OPTIONAL: which of `ids` this config surfaces, by the same rule as
   * {@link resolveDetail}. A visitor's page asks for every item its texts
   * mention at once, so read them in one query. Without it the page calls
   * `resolveDetail` for one id after the other.
   */
  resolveSurfacedIds?(args: {
    ids: string[];
    config: unknown;
    ctx: WidgetResolveContext;
  }): Promise<string[]>;
  /**
   * OPTIONAL: the cross-entity MENTION type whose records this widget
   * surfaces, e.g. `"incident"`. Set it alongside {@link resolveDetail}.
   *
   * Lets a public page resolve a `#` reference written in one item's update
   * into a link to another item's public detail page - but ONLY when that
   * target is itself surfaced by this page, which is the same anti-enumeration
   * gate `resolveDetail` already enforces.
   *
   * Declared BY THE OWNING PLUGIN rather than mapped in the platform: the
   * status-page packages must not know that `"incident"` means the incidents
   * widget, or they would depend upward on a domain plugin. The owner knows
   * both halves and states the correspondence once.
   */
  mentionType?: string;
  /**
   * The public detail-page KIND a resolved mention of {@link mentionType} links
   * to (the status page maps a kind to the route that renders it). Echoed to the
   * public renderer by `resolvePublicMentions`, so the frontend keeps no
   * mention-type table. Set alongside `mentionType`.
   */
  detailKind?: string;
  /**
   * Publish-time gate: throw if the EDITOR (the `userClient`, scoped to the
   * caller) cannot read every resource this config binds — "you cannot publish
   * what you cannot see". REQUIRED for any widget whose `boundResources` is
   * non-empty: the platform fails the publish CLOSED for a binding widget that
   * does not provide this (it owns the resource type, so it owns the check).
   * Content widgets (no bindings) omit it.
   */
  assertBindingsReadable?(args: {
    userClient: RpcClient;
    config: unknown;
  }): Promise<void>;
  /**
   * OPTIONAL: for system-scoped EVENT-FEED widgets (incidents, maintenance)
   * whose live scope the anonymous email-subscriber fan-out must respect. Return
   * the CURRENT effective set of catalog system ids this config surfaces,
   * resolved from the SAME live source the widget's `resolvePublic` uses (catalog
   * group expansion), so send-time scoping — the subscriber privacy boundary —
   * can NEVER drift from what the widget actually shows. Omit for widgets that
   * are not system-scoped event feeds; the fan-out ignores those.
   */
  resolveScopedSystems?(args: {
    config: unknown;
    ctx: WidgetResolveContext;
  }): Promise<Set<string>>;
  /**
   * OPTIONAL, for the same system-scoped EVENT-FEED widgets: the CURRENT set of
   * systems this config surfaces WITH their PUBLIC display names, so the public
   * subscribe form can offer a per-system subscription scope. MUST resolve the
   * same id set as {@link resolveScopedSystems} (share one scope helper so they
   * cannot drift) and apply the same public label override the widget renders
   * with, so a name here never differs from what the page shows. Omit for
   * widgets that are not system-scoped event feeds.
   */
  /**
   * OPTIONAL: the PUBLIC names this widget's config gives to systems (system id
   * -> label). The status page merges them across blocks into
   * {@link WidgetResolveContext.publicSystemLabels}, so every block shows the
   * same public name for a system. Only return labels the operator typed for
   * public display; never a catalog name.
   */
  publicSystemLabels?(args: { config: unknown }): Record<string, string>;
  resolveScopedSystemsDetailed?(args: {
    config: unknown;
    ctx: WidgetResolveContext;
  }): Promise<Array<{ id: string; name: string }>>;
  /**
   * OPTIONAL: the subscriber notification CATEGORY whose systems this widget
   * surfaces. The send-time fan-out scopes a notification to ONLY the widgets of
   * its own category, so a health status change reaches a page's subscribers
   * only through a HEALTH widget that shows the affected system, an incident
   * only through an incident widget, and so on. A widget that omits it never
   * contributes to a categorized notification's surfaced set (it still shows on
   * the page). Set it on every widget that also implements
   * {@link resolveScopedSystems}.
   */
  subscriptionCategory?: WidgetSubscriptionCategory;
  /**
   * OPTIONAL: the namespace of the persisted widget type id
   * (`<namespace>.<id>`). Defaults to the contributing plugin. Set it only for
   * a widget whose id was saved in page configs under another namespace before
   * its owning plugin contributed it (the status-page built-ins keep
   * `statuspage.`), so existing pages keep resolving. The registry accepts it
   * only for a (namespace, plugin) pair on the declared alias list
   * (`WIDGET_ID_NAMESPACE_ALIASES` in `@checkstack/status-page-common`); any
   * other plugin claiming a foreign namespace throws.
   */
  idNamespace?: string;
}

// ---------------------------------------------------------------------------
// Typed authoring: defineWidgetType
// ---------------------------------------------------------------------------

/**
 * Marks a {@link WidgetTypeDefinition} built by {@link defineWidgetType}. The
 * registry and the extension point only accept branded definitions, so every
 * contributed widget went through the typed helper (no hand-erased config).
 */
const widgetTypeBrand = Symbol.for("checkstack.statuspage.widgetType");

/** An erased widget type produced by {@link defineWidgetType}. */
export type WidgetTypeRegistration = WidgetTypeDefinition & {
  readonly [widgetTypeBrand]: true;
};

/** The parts of a widget type that do not depend on its config or DTO type. */
type WidgetTypeMeta = Pick<
  WidgetTypeDefinition,
  | "id"
  | "label"
  | "description"
  | "icon"
  | "category"
  | "binding"
  | "rendererRemote"
  | "previewFromConfig"
  | "example"
  | "mentionType"
  | "detailKind"
  | "subscriptionCategory"
  | "idNamespace"
>;

/**
 * The TYPED authoring shape of a widget type. `TConfig` comes from `config`
 * and `TDto` from `dtoSchema`; every handler receives the parsed `TConfig` and
 * `resolvePublic` must return a `TDto`, so a widget whose resolver drifts from
 * its own DTO schema (or reads a config field its schema does not have) does
 * not compile. Write widgets with {@link defineWidgetType}.
 */
export interface WidgetTypeSpec<
  TConfig,
  TDto,
  TDetail = never,
> extends WidgetTypeMeta {
  /** The stored config shape; handlers receive its parsed value. */
  config: Versioned<TConfig>;
  /** The public output shape (the allow-list) `resolvePublic` returns. */
  dtoSchema: z.ZodType<TDto>;
  /** Version of the `dtoSchema` shape; bump on a payload change. Defaults to 1. */
  dtoVersion?: number;
  /** See {@link WidgetTypeDefinition.boundResources}. */
  boundResources(config: TConfig): BoundResource[];
  /** See {@link WidgetTypeDefinition.resolvePublic}. */
  resolvePublic(args: {
    config: TConfig;
    ctx: WidgetResolveContext;
  }): Promise<NoInfer<TDto>>;
  /** See {@link WidgetTypeDefinition.resolveDetail}. */
  resolveDetail?(args: {
    id: string;
    config: TConfig;
    ctx: WidgetResolveContext;
  }): Promise<TDetail | null>;
  /** See {@link WidgetTypeDefinition.resolveSurfacedIds}. */
  resolveSurfacedIds?(args: {
    ids: string[];
    config: TConfig;
    ctx: WidgetResolveContext;
  }): Promise<string[]>;
  /** See {@link WidgetTypeDefinition.assertBindingsReadable}. */
  assertBindingsReadable?(args: {
    userClient: RpcClient;
    config: TConfig;
  }): Promise<void>;
  /** See {@link WidgetTypeDefinition.resolveScopedSystems}. */
  resolveScopedSystems?(args: {
    config: TConfig;
    ctx: WidgetResolveContext;
  }): Promise<Set<string>>;
  /** See {@link WidgetTypeDefinition.resolveScopedSystemsDetailed}. */
  resolveScopedSystemsDetailed?(args: {
    config: TConfig;
    ctx: WidgetResolveContext;
  }): Promise<Array<{ id: string; name: string }>>;
  /** See {@link WidgetTypeDefinition.publicSystemLabels}. */
  publicSystemLabels?(args: { config: TConfig }): Record<string, string>;
}

/**
 * Declare a status-page widget type with full typing, and get back the erased
 * {@link WidgetTypeRegistration} the registry stores.
 *
 * The helper is the ONLY place the config is parsed: page layouts store a
 * block's config unversioned, so every async handler reads it with
 * `config.parseAssumingV1` (migrations, then validation) and `boundResources`
 * (synchronous, used to collect bindings) with `config.validate`. A malformed
 * stored config therefore throws before your handler runs, exactly where the
 * service already expects a failing widget. The service still validates
 * `resolvePublic`'s result against `dtoSchema` at runtime before it leaves the
 * backend.
 *
 * ```ts
 * const LatencyConfigSchema = z.object({ label: z.string(), systemId: z.string() });
 * const LatencyDtoSchema = z.object({ label: z.string(), p95Ms: z.number() });
 *
 * export const latencyWidget = defineWidgetType({
 *   id: "latency",
 *   label: "Latency",
 *   description: "p95 latency of one system.",
 *   category: "Status",
 *   binding: "system",
 *   config: new Versioned({ version: 1, schema: LatencyConfigSchema }),
 *   dtoSchema: LatencyDtoSchema,
 *   boundResources: (config) => [{ resourceType: "catalog.system", resourceId: config.systemId }],
 *   async resolvePublic({ config }) {
 *     return { label: config.label, p95Ms: 120 };
 *   },
 * });
 * ```
 */
export function defineWidgetType<TConfig, TDto, TDetail = never>(
  spec: WidgetTypeSpec<TConfig, TDto, TDetail>,
): WidgetTypeRegistration {
  const {
    config,
    dtoSchema,
    dtoVersion,
    boundResources,
    resolvePublic,
    resolveDetail,
    resolveSurfacedIds,
    assertBindingsReadable,
    resolveScopedSystems,
    resolveScopedSystemsDetailed,
    publicSystemLabels,
    ...meta
  } = spec;
  const parse = (raw: unknown): Promise<TConfig> => config.parseStoredAssumingV1({ rawData: raw });
  const registration: WidgetTypeRegistration = {
    ...meta,
    [widgetTypeBrand]: true,
    config,
    dtoSchema,
    dtoVersion: dtoVersion ?? 1,
    boundResources: (raw) => boundResources(config.validateStored({ data: raw })),
    resolvePublic: async ({ config: raw, ctx }) =>
      resolvePublic({ config: await parse(raw), ctx }),
  };
  if (resolveDetail) {
    registration.resolveDetail = async ({ id, config: raw, ctx }) =>
      resolveDetail({ id, config: await parse(raw), ctx });
  }
  if (resolveSurfacedIds) {
    registration.resolveSurfacedIds = async ({ ids, config: raw, ctx }) =>
      resolveSurfacedIds({ ids, config: await parse(raw), ctx });
  }
  if (assertBindingsReadable) {
    registration.assertBindingsReadable = async ({ userClient, config: raw }) =>
      assertBindingsReadable({ userClient, config: await parse(raw) });
  }
  if (resolveScopedSystems) {
    registration.resolveScopedSystems = async ({ config: raw, ctx }) =>
      resolveScopedSystems({ config: await parse(raw), ctx });
  }
  if (resolveScopedSystemsDetailed) {
    registration.resolveScopedSystemsDetailed = async ({ config: raw, ctx }) =>
      resolveScopedSystemsDetailed({ config: await parse(raw), ctx });
  }
  if (publicSystemLabels) {
    // Synchronous (the status page merges labels while it lays out blocks), so
    // it validates the stored config like `boundResources` does.
    registration.publicSystemLabels = ({ config: raw }) =>
      publicSystemLabels({ config: config.validateStored({ data: raw }) });
  }
  return registration;
}

/** Extension point so any plugin can contribute a widget type. */
export interface StatusWidgetTypeExtensionPoint {
  /** Register a widget built with {@link defineWidgetType}. */
  register(definition: WidgetTypeRegistration): void;
}

/**
 * Register a status page widget type owned by a domain plugin.
 */
export const statusWidgetTypeExtensionPoint =
  createExtensionPoint<StatusWidgetTypeExtensionPoint>({
    plugin: pluginMetadata,
    id: "widgetType",
    contributions: { register: { ids: "local" } },
    description: "Register a status page widget type owned by a domain plugin.",
    since: "1.0.0",
  });
