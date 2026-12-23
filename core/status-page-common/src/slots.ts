import { pluginMetadata } from "./plugin-metadata";
import {
  createElement,
  type ComponentType,
  type ReactElement,
} from "react";
import type { z } from "zod";
import type { AccessRule, ResourceType, Text } from "@checkstack/common";
import {
  createSlot,
  type ExtensionScope,
  type RpcApi,
  type SlotOrdering,
} from "@checkstack/frontend-api";
import type { WidgetEditorPart } from "./widget-editor-parts";
import { isWidgetNamespaceAliasAllowed } from "./widget-namespaces";

/**
 * Props a status-page widget renderer receives. A renderer is a PURE, prop-only
 * component: it draws the already-resolved, field-allow-listed `data` DTO and
 * makes no data call of its own. Write renderers against the widget's DTO type
 * (`StatusWidgetRendererProps<MyDto>`) and register them with
 * {@link defineStatusWidgetRenderer} / {@link statusWidgetRenderer}, which
 * parse the incoming data with the widget's DTO schema first. The slot itself
 * stores the erased form (`data: unknown`).
 */
export interface StatusWidgetRendererProps<TDto = unknown> {
  data: TDto;
  label?: string;
  /**
   * Resolves a `#` mention inside authored markdown to a public href, or
   * `undefined` to render it as plain text. Passed by the host as a PROP (not
   * a context): a renderer ships in the owning plugin's lean public remote,
   * which does not share React contexts with the status-page bundle that
   * renders it. Absent on surfaces that resolve nothing (the builder preview).
   */
  resolveMention?: PublicMentionResolver;
  /**
   * Builds the href of the public detail page of an item (`{ kind, id }`), or
   * `undefined` when detail linking is not available (the builder preview).
   * A prop for the same reason as {@link resolveMention}.
   */
  buildDetailHref?: BuildDetailHref;
}

/** Resolves a `#` mention to a public href; `undefined` renders plain text. */
export type PublicMentionResolver = (ref: {
  type: string;
  id: string;
}) => string | undefined;

/**
 * Builds the public detail-page href of an item. `kind` is the detail kind the
 * surfacing widget declared (`detailKind`). Plain hrefs, consumed as `<a href>`
 * full navigations, so the routerless custom-domain bundle never crashes.
 */
export type BuildDetailHref = (args: {
  kind: string;
  id: string;
}) => string | undefined;

/**
 * Erase a typed renderer for the slot / renderer map. The returned component
 * parses `data` with `dtoSchema` (the SAME schema the backend widget validates
 * its output against, from the widget's `*-common` package) and renders nothing
 * when it does not match, so the typed component only ever sees a `TDto`.
 */
export function statusWidgetRenderer<TDto>({
  dtoSchema,
  component,
}: {
  dtoSchema: z.ZodType<TDto>;
  component: ComponentType<StatusWidgetRendererProps<NoInfer<TDto>>>;
}): (props: StatusWidgetRendererProps) => ReactElement | null {
  function ParsedStatusWidgetRenderer({
    data,
    ...rest
  }: StatusWidgetRendererProps): ReactElement | null {
    const parsed = dtoSchema.safeParse(data);
    if (!parsed.success) return null;
    return createElement(component, { ...rest, data: parsed.data });
  }
  return ParsedStatusWidgetRenderer;
}

/** Identifies which widget type a contributed renderer draws. */
export interface StatusWidgetRendererMetadata extends SlotOrdering {
  /** The qualified widget-type id, e.g. `myplugin.latency` (matches the block type). */
  widgetTypeId: string;
  /**
   * Where the widget's CONTENT is managed, shown as a link on the widget's
   * block in the status-page builder (e.g. the announcements widget links to
   * the Announcements settings page). The owning plugin supplies it, so the
   * builder never needs to know the domain.
   */
  manageLink?: StatusWidgetManageLink;
}

/** A builder link to the page that manages a widget's content. */
export interface StatusWidgetManageLink {
  /** Sentence-case link text, e.g. "Manage announcements". */
  label: Text;
  /** In-app path, e.g. `resolveRoute(announcementRoutes.routes.manage)`. */
  href: string;
}

/**
 * Frontend counterpart of the backend `statusWidgetTypeExtensionPoint`. A plugin
 * that contributes a widget TYPE on the backend contributes its RENDERER here so
 * its widget actually draws on a status page. The status-page frontend resolves
 * a block's renderer by `widgetTypeId`; built-in renderers are always present,
 * plugin-contributed ones are merged in from this slot.
 *
 * This is a slot (not a backend-style extension point) because that is the
 * idiomatic frontend mechanism: plugins declare it in their `extensions[]` and
 * it is collected through the plugin registry with no extra lifecycle.
 */
export const StatusWidgetRendererSlot = createSlot<
  StatusWidgetRendererProps,
  StatusWidgetRendererMetadata
>({ plugin: pluginMetadata, id: "widget-renderer" });

/**
 * Declare a status-page widget renderer for one of your widget types. Pass the
 * LOCAL widget id (the same `id` you gave the backend `registerWidgetType`) plus
 * your plugin's `extensionScope`; the qualified id (`${pluginId}.${id}`) is computed for
 * you, exactly like the backend registry — so the renderer always matches the
 * block type and there is no prefix to keep in sync by hand. Put the result in
 * your frontend plugin's `extensions: [...]`. Pass the widget's DTO schema (the
 * one its backend `defineWidgetType` declares, shared through your `*-common`
 * package): the component is typed from it and only renders data that parses.
 *
 * ```tsx
 * import { pluginMetadata, LatencyDtoSchema } from "./common"; // your plugin's *-common package
 *
 * createFrontendPlugin({
 *   metadata: pluginMetadata,
 *   extensions: [
 *     defineStatusWidgetRenderer({
 *       scope: extensionScope({ plugin: pluginMetadata }),
 *       id: "latency", // -> resolves "myplugin.latency"
 *       dtoSchema: LatencyDtoSchema,
 *       component: LatencyRenderer, // React.FC<StatusWidgetRendererProps<LatencyDto>>
 *     }),
 *   ],
 * });
 * ```
 *
 * The component MUST be pure and prop-only (it only ever receives the resolved
 * DTO) — that is what keeps a third-party widget unable to leak data.
 */
export function defineStatusWidgetRenderer<TDto>(input: {
  /** The contributing plugin's scope (`extensionScope({ plugin: pluginMetadata })`). */
  scope: ExtensionScope;
  /** Local widget-type id, e.g. `latency` (qualified to `${pluginId}.latency`). */
  id: string;
  /**
   * The namespace the widget type is persisted under when it is NOT the
   * plugin's own id: the same declared alias the backend registration uses
   * (`idNamespace`, see `WIDGET_ID_NAMESPACE_ALIASES`). Throws for a plugin
   * that is not on the alias list, so a plugin can neither squat nor shadow
   * another namespace's widget renderer.
   */
  idNamespace?: string;
  /** The widget's public DTO schema; `component` receives its parsed value. */
  dtoSchema: z.ZodType<TDto>;
  component: ComponentType<StatusWidgetRendererProps<NoInfer<TDto>>>;
  /** Optional builder link to where the widget's content is managed. */
  manageLink?: StatusWidgetManageLink;
}) {
  const namespace = input.idNamespace ?? input.scope.idPrefix;
  if (
    namespace !== input.scope.idPrefix &&
    !isWidgetNamespaceAliasAllowed({
      namespace,
      pluginId: input.scope.idPrefix,
    })
  ) {
    throw new Error(
      `Plugin '${input.scope.idPrefix}' may not contribute a status-page widget renderer under the namespace '${namespace}': it is not on the declared alias list (WIDGET_ID_NAMESPACE_ALIASES).`,
    );
  }
  const widgetTypeId = `${namespace}.${input.id}`;
  return input.scope.slot(StatusWidgetRendererSlot, {
    // `widget-renderer.` rather than a `.renderer` suffix: the scope refuses a
    // local id that already starts with the plugin id, and a widget may share
    // its plugin's name (maintenance's `maintenance` widget).
    id: `widget-renderer.${input.id}`,
    component: statusWidgetRenderer({
      dtoSchema: input.dtoSchema,
      component: input.component,
    }),
    metadata: input.manageLink
      ? { widgetTypeId, manageLink: input.manageLink }
      : { widgetTypeId },
  });
}

/** A system the status-page builder can scope a block to. */
export interface StatusPageScopeSystem {
  id: string;
  name: string;
}

/** A group of systems the builder can scope a block to (expands to its systems). */
export interface StatusPageScopeGroup {
  id: string;
  name: string;
  systemIds: string[];
}

/** An environment the builder can limit a published page to. */
export interface StatusPageScopeEnvironment {
  id: string;
  name: string;
}

/**
 * The access rule and resource type that decide which of the offered systems a
 * caller may put on a page. Supplied by the owner of the systems so the
 * builder can filter its pickers without importing that domain.
 */
export interface StatusPageScopeSystemAccess {
  accessRule: AccessRule;
  objectType: ResourceType;
}

/**
 * Everything the status-page builder offers in its scope pickers (which systems
 * / groups a block covers, which environments a page publishes).
 */
export interface StatusPageScopeOptions {
  systems: StatusPageScopeSystem[];
  groups: StatusPageScopeGroup[];
  environments: StatusPageScopeEnvironment[];
  /**
   * How to tell which systems the caller may offer on a page (they must be able
   * to manage the system). Omitted when the contributor does not scope systems;
   * the builder then offers every system.
   */
  systemAccess?: StatusPageScopeSystemAccess;
}

/** Slot metadata: a loader for (part of) the builder's scope options. */
export interface StatusPageScopeSourceMetadata extends SlotOrdering {
  /**
   * Loads the options this contributor owns, as the signed-in user (scope
   * `rpcApi` to your own plugin with `rpcApi.forPlugin(MyApi)`), so the builder
   * only offers what that user may read. Omitted lists contribute nothing.
   */
  loadScopeOptions: (ctx: {
    rpcApi: RpcApi;
  }) => Promise<Partial<StatusPageScopeOptions>>;
}

/**
 * Contribution point for the status-page builder's scope pickers. The status
 * page is a platform surface: it DEFINES this slot and stays ignorant of where
 * systems, groups and environments come from; the plugin that owns them (the
 * catalog) SUPPLIES a loader here. Contributions are concatenated in plugin
 * order. The extension has no component;
 * contribute it with `ext.metadata(...)`.
 *
 * ```tsx
 * ext.metadata(StatusPageScopeSourceSlot, {
 *   id: "status-page-scope-source",
 *   metadata: {
 *     loadScopeOptions: async ({ rpcApi }) => {
 *       const { systems } = await rpcApi.forPlugin(CatalogApi).listSystems({});
 *       return { systems: systems.map((s) => ({ id: s.id, name: s.name })) };
 *     },
 *   },
 * });
 * ```
 */
export const StatusPageScopeSourceSlot = createSlot<
  undefined,
  StatusPageScopeSourceMetadata
>({ plugin: pluginMetadata, id: "builder.scope-source" });

// ===========================================================================
// Widget editor parts (bespoke editors for a group of config keys)
// ===========================================================================

/**
 * Props of a contributed widget editor part. `value` is the part's slice of
 * the block config, typed from the part's schema; `onChange` emits the next
 * slice (the builder merges it into the config).
 */
export interface StatusWidgetEditorPartProps<T = Record<string, unknown>> {
  value: T;
  onChange: (next: T) => void;
  /** Systems and groups the caller may put on the page (the builder's scope options). */
  scope: {
    systems: StatusPageScopeSystem[];
    groups: StatusPageScopeGroup[];
  };
  /** Inline errors of the block config, keyed by config path (`systemIds.0`). */
  errors: Readonly<Record<string, string>>;
  /** Prefix for DOM ids, unique per block. */
  idPrefix: string;
}

/** Metadata of a {@link StatusWidgetEditorPartSlot} contribution. */
export interface StatusWidgetEditorPartMetadata extends SlotOrdering {
  /** The part id (`WidgetEditorPart.id`). */
  partId: string;
  /** The config keys the part edits; the shared form skips them. */
  keys: readonly string[];
}

/**
 * Renderers of widget editor parts. The builder looks a widget's declared
 * parts (`withWidgetEditorParts`) up here by id and renders the shared field
 * form for every other config key, so no widget id is special-cased in the
 * builder. Contribute with {@link defineStatusWidgetEditorPart}.
 */
export const StatusWidgetEditorPartSlot = createSlot<
  StatusWidgetEditorPartProps,
  StatusWidgetEditorPartMetadata
>({ plugin: pluginMetadata, id: "widget-editor-part" });

/**
 * The part's slice of a block config: parsed with the part schema (defaults
 * applied), keeping every key that parses on its own when the whole slice
 * does not, so one bad stored value never blanks the others.
 */
export function editorPartValue<T extends Record<string, unknown>>({
  part,
  config,
}: {
  part: WidgetEditorPart<T>;
  config: Readonly<Record<string, unknown>>;
}): T {
  const slice = Object.fromEntries(
    part.keys
      .filter((key) => config[key] !== undefined)
      .map((key) => [key, config[key]]),
  );
  // A plain zod object (not a Versioned): the part slice is fresh input.
  const { schema } = part;
  const parsed = schema.safeParse(slice);
  if (parsed.success) return parsed.data;
  const kept = Object.fromEntries(
    Object.entries(slice).filter(
      ([key, value]) => schema.safeParse({ [key]: value }).success,
    ),
  );
  const fallback = schema.safeParse(kept);
  if (fallback.success) return fallback.data;
  return schema.parse({});
}

/**
 * Contribute the renderer of a widget editor part (declared in your
 * `*-common` with `defineWidgetEditorPart`). The component's `value` is typed
 * from the part schema and always parses.
 *
 * ```tsx
 * defineStatusWidgetEditorPart({
 *   scope: extensionScope({ plugin: pluginMetadata }),
 *   id: "event-feed-scope.editor", // minted as "<pluginId>.event-feed-scope.editor"
 *   part: eventFeedScopeEditorPart,
 *   component: EventFeedScopeEditor,
 * });
 * ```
 */
export function defineStatusWidgetEditorPart<T extends Record<string, unknown>>({
  scope,
  id,
  part,
  component,
}: {
  /** The contributing plugin's scope (`extensionScope({ plugin: pluginMetadata })`). */
  scope: ExtensionScope;
  /** Local extension id; the scope prefixes it with the plugin id. */
  id: string;
  part: WidgetEditorPart<T>;
  component: ComponentType<StatusWidgetEditorPartProps<NoInfer<T>>>;
}) {
  function ParsedEditorPart(props: StatusWidgetEditorPartProps): ReactElement {
    return createElement(component, {
      ...props,
      value: editorPartValue({ part, config: props.value }),
      onChange: (next: T) => props.onChange(next),
    });
  }
  return scope.slot(StatusWidgetEditorPartSlot, {
    id,
    component: ParsedEditorPart,
    metadata: { partId: part.id, keys: part.keys },
  });
}
