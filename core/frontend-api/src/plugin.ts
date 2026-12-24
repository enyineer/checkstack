import { declaringPluginId } from "@checkstack/common";
import { pluginError } from "@checkstack/common/host";
import React from "react";
import { ApiRef } from "./api-ref";
import {
  DashboardSlot,
  ShellHeadlessSlot,
  type DashboardSectionMetadata,
  type SlotDefinition,
} from "./slots";
import type { FrontendSettingsRegistrations } from "./settings";
import type {
  DeclaringPlugin,
  Gate,
  RouteDefinition,
  PluginMetadata,
  ProcedureWithMeta,
  ResourceType,
} from "@checkstack/common";
import type { MentionProvider } from "./mentions";
import type { DisplayNameNamespace } from "./display-names";

/**
 * Extract the context type from a SlotDefinition.
 */
export type SlotContext<T> = T extends SlotDefinition<infer C, unknown>
  ? C
  : never;

/**
 * Extract the metadata type from a SlotDefinition.
 */
export type SlotMetadata<T> = T extends SlotDefinition<unknown, infer M>
  ? M
  : never;

declare const extensionBrand: unique symbol;

/**
 * Props of the component a slot's extensions render. A slot without a context
 * renders its extensions with no props at all.
 */
export type SlotComponentProps<TSlot> =
  SlotContext<TSlot> extends undefined
    ? Record<never, never>
    : SlotContext<TSlot>;

/**
 * Type-safe extension that infers component props and metadata from the
 * slot definition.
 *
 * Extensions are BRANDED: the only way to get one is {@link createSlotExtension}
 * or one of the `define*` helpers / {@link extensionScope} methods built on it,
 * so a raw `{ id, slot, component }` literal does not compile in
 * {@link FrontendPlugin.extensions}. Those helpers are what check the
 * component against the slot's context and require `metadata` exactly when the
 * slot declares it.
 *
 * The `metadata` field stays optional on this interface so that aggregate types
 * like `Extension[]` accept extensions for slots that declare no metadata.
 */
export interface Extension<
  TSlot extends SlotDefinition<unknown, unknown> = SlotDefinition<
    unknown,
    unknown
  >
> {
  readonly [extensionBrand]: true;
  id: string;
  slot: TSlot;
  /**
   * Eager component. Use for LIGHT, always-rendered contributions (navbar,
   * user-menu items) where code-splitting would just add a load flash. At most
   * one of `component` / `load` is set; a metadata-only extension sets neither.
   */
  component?: React.ComponentType<SlotComponentProps<TSlot>>;
  /**
   * Lazy loader for HEAVY or page-scoped contributions. The framework wraps it
   * in React.lazy + Suspense + a per-plugin error boundary (see
   * `getLazyContribution`), so the chunk loads on demand and a failure is
   * contained to this contribution. Named exports: `() => import("./X").then(
   * (m) => ({ default: m.X }))`.
   */
  load?: () => Promise<{
    default: React.ComponentType<SlotComponentProps<TSlot>>;
  }>;
  metadata?: SlotMetadata<TSlot>;
  /**
   * The contract procedures the contribution reads (its component and its
   * metadata hooks, e.g. `[problemsContract.listProblems]`). Every host
   * (`ExtensionSlot`, `useSlotExtensions`: Home sections, system tabs,
   * dashboard widgets, ...) mounts the contribution only for a caller who may
   * read all of them (`readsGate`, evaluated with `evaluateGate`), so a
   * section never shows up for a caller who cannot read its content.
   * `scripts/slot-reads.test.ts` fails when a contribution reads a procedure
   * it does not declare here or in `optionalReads`.
   */
  reads?: readonly ProcedureWithMeta[];
  /**
   * Procedures the contribution also reads but can do without (it renders the
   * rest when one is denied). Declared so the reads are visible, never gating.
   */
  optionalReads?: readonly ProcedureWithMeta[];
}

/** What a contribution declares it reads (see {@link Extension.reads}). */
export interface ExtensionReads {
  reads?: readonly ProcedureWithMeta[];
  optionalReads?: readonly ProcedureWithMeta[];
}

/** A contribution is provided either eagerly (`component`) or lazily (`load`). */
type SlotExtensionImpl<TSlot extends SlotDefinition<unknown, unknown>> =
  | {
      component: React.ComponentType<SlotComponentProps<TSlot>>;
      load?: never;
    }
  | {
      load: () => Promise<{
        default: React.ComponentType<SlotComponentProps<TSlot>>;
      }>;
      component?: never;
    };

/**
 * The `metadata` field of a slot extension, by what the slot declares:
 *  - no metadata type: forbidden;
 *  - a metadata type with at least one REQUIRED field: required;
 *  - a metadata type whose every field is optional (`{} extends Metadata`, e.g.
 *    `SlotOrdering`): optional.
 *
 * The last rule is what makes "add an optional field to a slot's metadata" a
 * non-breaking change for every filler already written against the slot.
 */
export type SlotMetadataField<TSlot extends SlotDefinition<unknown, unknown>> =
  SlotMetadata<TSlot> extends undefined
    ? { metadata?: undefined }
    : Record<never, never> extends SlotMetadata<TSlot>
      ? { metadata?: SlotMetadata<TSlot> }
      : { metadata: SlotMetadata<TSlot> };

/**
 * Input shape for `createSlotExtension`. Requires `metadata` when the slot
 * declares a metadata type with a required field, makes it optional when every
 * field is optional, forbids it when the slot declares none, and requires
 * exactly one of `component` (eager) / `load` (lazy).
 */
export type SlotExtensionInput<TSlot extends SlotDefinition<unknown, unknown>> =
  { id: string } & SlotMetadataField<TSlot> &
    ExtensionReads &
    SlotExtensionImpl<TSlot>;

/**
 * Input shape for `defineMetadataExtension`: an extension that exists only for
 * its `metadata` (system actions, automation option resolvers, tour chapters,
 * ...). It has no component, so the slot's consumers read the metadata and
 * nothing is rendered.
 */
export type MetadataExtensionInput<TSlot extends SlotDefinition<unknown, unknown>> =
  { id: string; metadata: SlotMetadata<TSlot> } & ExtensionReads;

/**
 * Helper to create a type-safe extension from a slot definition.
 * Ensures the component props match the slot's expected context and that
 * `metadata` matches the slot's metadata contract (required when the slot
 * declares typed metadata, forbidden otherwise).
 */
export function createSlotExtension<
  TSlot extends SlotDefinition<unknown, unknown>
>(slot: TSlot, extension: SlotExtensionInput<TSlot>): Extension<TSlot> {
  return {
    ...extension,
    slot,
  } as Extension<TSlot>;
}

/**
 * An extension with metadata and nothing to render. Use it for slots whose
 * consumers only read `metadata`; there is no `component: () => null`.
 *
 * @public Declares a slot filler that is only data, with its types checked.
 */
export function defineMetadataExtension<
  TSlot extends SlotDefinition<unknown, unknown>
>(slot: TSlot, extension: MetadataExtensionInput<TSlot>): Extension<TSlot> {
  return { ...extension, slot } as Extension<TSlot>;
}

/** Input of {@link defineHeadless}: a component that renders nothing visible. */
export type HeadlessInput = { id: string } & ExtensionReads &
  SlotExtensionImpl<typeof ShellHeadlessSlot>;

/**
 * A headless component mounted ONCE by the app shell (a synchronizer, a guard,
 * a registrar). It renders nothing visible and is also mounted in kiosk mode.
 *
 * @public Declares a slot filler that draws nothing, with its types checked.
 */
export function defineHeadless(input: HeadlessInput): Extension<typeof ShellHeadlessSlot> {
  return createSlotExtension(ShellHeadlessSlot, input);
}

/**
 * Input of {@link defineDashboardWidget}: a dashboard section together with how
 * it presents itself as a widget on configurable dashboards. `title`,
 * `description`, `icon` and `defaultSize` label it in the widget picker;
 * `order` positions it on the stacked fallback dashboard.
 */
export type DashboardWidgetInput = { id: string } & DashboardSectionMetadata &
  ExtensionReads &
  SlotExtensionImpl<typeof DashboardSlot>;

/**
 * A section on the dashboard. The `id` doubles as the widget id stored in saved
 * dashboard layouts, so it must never change.
 *
 * @public Declares a dashboard widget outside the plugin definition, with its types
 * checked.
 */
export function defineDashboardWidget({
  id,
  order,
  title,
  description,
  icon,
  defaultSize,
  ...impl
}: DashboardWidgetInput): Extension<typeof DashboardSlot> {
  return createSlotExtension(DashboardSlot, {
    id,
    metadata: { order, title, description, icon, defaultSize },
    ...impl,
  });
}

/**
 * Extension factory bound to ONE plugin. Every `id` you pass is LOCAL and gets
 * the plugin id prefixed (`"system-tab.incidents"` becomes
 * `"incident.system-tab.incidents"`), so ids are never typed twice and cannot
 * be mistyped. Passing an id that already carries the prefix throws.
 */
export interface ExtensionScope {
  /** The plugin id every extension id is prefixed with. */
  readonly idPrefix: string;
  /** The full id a local id becomes. */
  fullId(localId: string): string;
  /** An extension for `slot` (see {@link createSlotExtension}). */
  slot<TSlot extends SlotDefinition<unknown, unknown>>(
    slot: TSlot,
    extension: SlotExtensionInput<TSlot>,
  ): Extension<TSlot>;
  /** A metadata-only extension (see {@link defineMetadataExtension}). */
  metadata<TSlot extends SlotDefinition<unknown, unknown>>(
    slot: TSlot,
    extension: MetadataExtensionInput<TSlot>,
  ): Extension<TSlot>;
  /** A headless shell component (see {@link defineHeadless}). */
  headless(input: HeadlessInput): Extension<typeof ShellHeadlessSlot>;
  /** A dashboard section / widget (see {@link defineDashboardWidget}). */
  dashboardWidget(input: DashboardWidgetInput): Extension<typeof DashboardSlot>;
}

/**
 * Create the {@link ExtensionScope} of a plugin.
 *
 * `idPrefix` defaults to the plugin id. Override it only where a plugin
 * contributes on behalf of another feature and the persisted ids already carry
 * that feature's name (catalog contributes the automation tab as
 * `automation.system-tab.automations`).
 */
export function extensionScope({
  plugin,
  idPrefix = declaringPluginId({ plugin, what: "extensionScope" }),
}: {
  /** The contributing plugin (its `pluginMetadata`). */
  plugin: DeclaringPlugin;
  idPrefix?: string;
}): ExtensionScope {
  const fullId = (localId: string): string => {
    if (localId.startsWith(`${idPrefix}.`)) {
      throw pluginError({ code: "CSP601", message: `Extension id "${localId}" already starts with "${idPrefix}.": pass the local part only, the scope adds the prefix.` });
    }
    return `${idPrefix}.${localId}`;
  };
  return {
    idPrefix,
    fullId,
    slot: (slot, extension) =>
      createSlotExtension(
        slot,
        Object.assign({}, extension, { id: fullId(extension.id) }),
      ),
    metadata: (slot, extension) =>
      defineMetadataExtension(slot, { ...extension, id: fullId(extension.id) }),
    headless: (input) => defineHeadless({ ...input, id: fullId(input.id) }),
    dashboardWidget: (input) =>
      defineDashboardWidget({ ...input, id: fullId(input.id) }),
  };
}

/**
 * A query-aware redirect for an old URL that a plain `RouteSpec.legacy` path
 * cannot express (the target depends on the query string).
 */
export interface LegacyRedirect {
  /** Absolute old path pattern, e.g. `/auth/settings`. */
  from: string;
  /**
   * Build the new URL (path plus optional `?query`) from the matched params and
   * the old query string.
   */
  to: (context: {
    params: Record<string, string>;
    search: URLSearchParams;
  }) => string;
}

/** Fields common to every route, regardless of eager/lazy. */
interface PluginRouteBase {
  /** Route definition from common package */
  route: RouteDefinition;
  /**
   * Who may reach the route, and see its sidebar entry and palette result:
   * ONE serializable {@link Gate} (`{ procedure }`, `{ anyRule }`,
   * `{ signedIn }`, `{ public }`, ...), evaluated by the shell's single
   * evaluator. A route that calls a procedure of a team-scopable type gates on
   * that procedure (`{ procedure: FooApi.contract.listFoos }`), so team-scoped
   * users reach it exactly when the backend will let them in. Required: there
   * is no implicit "open" route.
   */
  gate: Gate;
  /**
   * Which chrome the route renders in:
   *  - `"app"` (default): the authenticated app shell;
   *  - `"minimal"`: auth flows (rendered in the app shell until the Porcelain
   *    shell ships its minimal layout);
   *  - `"none"`: no chrome at all - public/standalone surfaces (e.g. a
   *    published status page). The route still lives inside the API/session
   *    providers, so it can call the API.
   */
  chrome?: "app" | "minimal" | "none";
  /**
   * Which global scope controls the top bar shows for this page (see
   * `useGlobalScope`). None by default: a page that reads the environment
   * opts in with `environment: true`, one that reads data over time with
   * `time: true`.
   */
  scope?: RouteScope;
  /** The page supports wall mode (`?kiosk`): no chrome, forced dark theme. */
  kiosk?: boolean;
  /**
   * Record visits to this page in the user's Recent list. For a detail page,
   * name the resource it shows (`resourceType` + the route param holding the
   * id) so the Recent entry points at the object; `true` records the page.
   * Listed level-2 pages are recorded without this.
   */
  recent?: true | { resourceType: ResourceType; idParam: string };
}

/** Global scope controls a route shows in the top bar. */
export interface RouteScope {
  environment?: boolean;
  time?: boolean;
}

/**
 * Route configuration for a frontend plugin. Provide EXACTLY one of:
 *  - `load` (default): a lazy page loader. The framework code-splits the page
 *    and wraps it in Suspense + a per-plugin error boundary (see
 *    `getLazyContribution`), so the chunk is fetched on navigation, never in
 *    the initial load. Named-export pages: `() => import("./pages/Foo").then(
 *    (m) => ({ default: m.Foo }))`.
 *  - `element`: an eagerly-rendered element. Reserve for the rare page that
 *    must paint without a chunk fetch (e.g. the login page on the
 *    unauthenticated critical path).
 */
export type PluginRoute = PluginRouteBase &
  (
    | { load: () => Promise<{ default: React.ComponentType }>; element?: never }
    | { element: React.ReactNode; load?: never }
  );

/**
 * Routing half of a cross-entity mention provider (see `mentions.ts`). Declared
 * on the plugin that owns the record type; the registry installs it when the
 * plugin registers, so already-written mentions resolve as soon as the plugin
 * loads and independently of anything React renders. The search half installs
 * later from a headless component (it needs an RPC client).
 */
export type PluginMention = Pick<
  MentionProvider,
  "type" | "label" | "toRoute"
>;

/** Reads another API while an API is built; the order of plugins does not matter. */
export interface ApiFactoryDeps {
  get: <T>(ref: ApiRef<T>) => T;
}

declare const pluginApiBrand: unique symbol;

/**
 * An API a plugin provides. BRANDED: {@link defineApi} is the only way to get
 * one, because it checks that the factory builds what the ref promises.
 */
export interface PluginApi {
  readonly [pluginApiBrand]: true;
  ref: ApiRef<unknown>;
  factory: (deps: ApiFactoryDeps) => unknown;
}

/**
 * Provide the implementation of an API ref. The factory must return the type
 * the ref was created with, so `useApi(ref)` never hands out something else.
 *
 * @example
 * interface WeatherApi { temperature(args: { city: string }): Promise<Response> }
 * const weatherApiRef = createApiRef<WeatherApi>({ plugin: pluginMetadata, id: "weather" });
 *
 * createFrontendPlugin({
 *   metadata: pluginMetadata,
 *   apis: [
 *     defineApi({
 *       ref: weatherApiRef,
 *       factory: ({ get }) => ({
 *         temperature: ({ city }) => get(fetchApiRef).fetch(`https://weather.example/${city}`),
 *       }),
 *     }),
 *   ],
 * });
 */
export function defineApi<T>(api: {
  ref: ApiRef<T>;
  factory: (deps: ApiFactoryDeps) => NoInfer<T>;
}): PluginApi {
  return api as unknown as PluginApi;
}

/**
 * Frontend plugin configuration.
 * Uses PluginMetadata from the common package for consistent plugin identification.
 */
export interface FrontendPlugin {
  /** Plugin metadata from the common package (contains pluginId) */
  metadata: PluginMetadata;
  /**
   * What the plugin contributes to other plugins' slots. Build them with the
   * plugin's {@link extensionScope} (local ids, prefixed for you) or the
   * `define*` helpers; raw object literals do not compile.
   */
  extensions?: Extension[];
  /**
   * API implementations the plugin provides (omit when it provides none). Build
   * them with {@link defineApi}; raw object literals do not compile.
   */
  apis?: PluginApi[];
  routes?: PluginRoute[];

  /**
   * Query-aware redirects for old URLs whose target depends on the query
   * string. Plain renames belong in the route's `RouteSpec.legacy` instead.
   */
  redirects?: LegacyRedirect[];

  /**
   * Mention providers for the record types this plugin owns (routing half).
   * Installed when the plugin registers; no module-scope call needed.
   */
  mentions?: PluginMention[];

  /**
   * Display-name namespaces for the plugin-defined ids this plugin owns (its
   * collectors, strategies, problem kinds, ...). Each carries the REQUIRED
   * noun and a batch resolver; the UI shows "Unknown {noun}" only for ids
   * that no longer exist. Installed when the plugin registers.
   */
  displayNames?: DisplayNameNamespace[];

  /**
   * Settings pages this plugin owns and sections it contributes to other
   * plugins' settings pages (descriptors from the plugin's `*-common`). The
   * page's routes are SYNTHESIZED from its descriptor (`/settings/<id>`, its
   * IA node, label, order, keywords, icon, gate and legacy paths), so a
   * settings page never declares a route of its own.
   */
  settings?: FrontendSettingsRegistrations;
}

/**
 * Declare a frontend plugin. The plugin object is data: every contribution to
 * another plugin (tour chapters, system tabs, settings sections, ...) is an
 * extension of that plugin's own slot, built with the plugin's
 * {@link extensionScope}; the shape carries no fields for specific platform
 * plugins.
 */
export function createFrontendPlugin(plugin: FrontendPlugin): FrontendPlugin {
  return plugin;
}
