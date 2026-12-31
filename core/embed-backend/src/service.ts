import { resolveText } from "@checkstack/common";
import type {
  EmbedWidgetPrincipal,
  EmbedWidgetResolveContext,
} from "@checkstack/embed-backend-api";
import {
  decideInstanceWidgetAccess,
  decideViewerWidgetAccess,
  decideWidgetDataAccess,
  type EntityLink,
  type WidgetDataEnvelope,
  type WidgetDescriptor,
  type WidgetSurface,
} from "@checkstack/embed-common";

import type { RegisteredWidget, WidgetRegistry } from "./widget-registry";

/**
 * The embed platform's read logic, pure where it can be: which widgets a
 * surface shows for an entity (`listWidgets`) and one widget's bounded DTO for
 * the viewer (`resolveWidgetData`). The router wires the RPC context and the
 * entity-link providers; this module holds the decisions so they are unit
 * testable without a database.
 */

/** The kind of a host entity ref (`component:default/x` -> `component`). */
export function entityRefKind({ entityRef }: { entityRef: string }): string | undefined {
  const colon = entityRef.indexOf(":");
  return colon > 0 ? entityRef.slice(0, colon) : undefined;
}

/** A minimal glob (`*` wildcard) match for `appliesTo.entityRefPattern`. */
function matchesRefPattern({
  pattern,
  entityRef,
}: {
  pattern: string;
  entityRef: string;
}): boolean {
  const escaped = pattern.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`);
  const regex = new RegExp(`^${escaped.replaceAll("*", ".*")}$`);
  return regex.test(entityRef);
}

/**
 * Whether a widget applies to a host entity. A `home` surface passes no
 * entityRef: only widgets that declare no entity kinds (or none at all) apply.
 */
export function widgetApplies({
  widget,
  entityRef,
}: {
  widget: RegisteredWidget;
  entityRef?: string;
}): boolean {
  const { entityKinds, entityRefPattern } = widget.appliesTo;
  if (entityRef === undefined) {
    return (entityKinds ?? []).length === 0 && entityRefPattern === undefined;
  }
  if (entityRefPattern !== undefined && !matchesRefPattern({ pattern: entityRefPattern, entityRef })) {
    return false;
  }
  if (entityKinds !== undefined && entityKinds.length > 0) {
    const kind = entityRefKind({ entityRef });
    if (kind === undefined || !entityKinds.includes(kind)) return false;
  }
  return true;
}

export interface ListWidgetsArgs {
  registry: WidgetRegistry;
  surface: WidgetSurface;
  entityRef?: string;
  environment: string;
  /** Whether the surface shows any widgets at all (the admin toggle). */
  surfaceEnabled: boolean;
  /** Widget ids an admin switched off on this surface. */
  disabledWidgetIds: readonly string[];
}

/**
 * The widgets a surface shows for an entity, as PUBLIC descriptors: the
 * declaration without its internal `dataSource` wiring, plus the environment.
 * A disabled surface, or a widget an admin switched off, is omitted.
 */
export function listWidgets({
  registry,
  surface,
  entityRef,
  environment,
  surfaceEnabled,
  disabledWidgetIds,
}: ListWidgetsArgs): WidgetDescriptor[] {
  if (!surfaceEnabled) return [];
  const disabled = new Set(disabledWidgetIds);
  return registry
    .list()
    .filter((widget) => widget.surface === surface)
    .filter((widget) => widgetApplies({ widget, entityRef }))
    .filter((widget) => !disabled.has(widget.qualifiedId))
    .map((widget) => {
      const {
        dataSource: _dataSource,
        dtoSchema: _dtoSchema,
        dtoVersion: _dtoVersion,
        resolve: _resolve,
        isTruncated: _isTruncated,
        viewerScoped: _viewerScoped,
        qualifiedId: _qualifiedId,
        ownerPluginId: _ownerPluginId,
        label,
        description,
        ...declaration
      } = widget;
      return {
        ...declaration,
        id: widget.qualifiedId,
        title: resolveText(label),
        ...(description === undefined ? {} : { description: resolveText(description) }),
        environment,
      };
    });
}

export interface ResolveWidgetDataArgs {
  widget: RegisteredWidget;
  /** The catalog system ids the host entity resolves to. */
  linkedSystemIds: readonly string[];
  /** The catalog system ids the viewer may read. */
  readableSystemIds: readonly string[];
  /** Runs the widget's resolver with the allowed systems. */
  runResolve: (args: {
    systemIds: readonly string[];
  }) => Promise<unknown>;
  /** Builds the "Open in Checkstack" deep link for the resolved systems. */
  openUrl: (args: { systemIds: readonly string[] }) => Promise<string>;
}

/** Why a widget's data was refused (mirrors `WidgetDataDeniedReason`). */
export type ResolveWidgetDataResult =
  | { ok: true; envelope: WidgetDataEnvelope }
  | { ok: false; reason: "not-linked" | "no-readable-system" };

/**
 * Resolve one widget's bounded DTO for the viewer: filter the entity's linked
 * systems to what the viewer may read (`decideWidgetDataAccess`), run the
 * widget's resolver over the intersection, and validate the result against the
 * widget's own `dtoSchema` (fail closed). A viewer who may read none of the
 * linked systems is denied, never shown an empty widget.
 */
export async function resolveWidgetData({
  widget,
  linkedSystemIds,
  readableSystemIds,
  runResolve,
  openUrl,
}: ResolveWidgetDataArgs): Promise<ResolveWidgetDataResult> {
  const decision = decideWidgetDataAccess({
    widgetSystemIds: linkedSystemIds,
    readableSystemIds,
  });
  if (!decision.allowed) return { ok: false, reason: decision.reason };

  const raw = await runResolve({ systemIds: decision.systemIds });
  const parsed = widget.dtoSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Widget "${widget.qualifiedId}" produced a payload outside its DTO allow-list.`,
    );
  }
  const data = parsed.data as Record<string, unknown>;
  const envelope: WidgetDataEnvelope = {
    widgetId: widget.qualifiedId,
    data,
    dtoVersion: widget.dtoVersion,
    freshAt: new Date().toISOString(),
    openUrl: await openUrl({ systemIds: decision.systemIds }),
    truncated: widget.isTruncated?.(data) ?? false,
    ...(decision.hiddenCount > 0 ? { hiddenCount: decision.hiddenCount } : {}),
  };
  return { ok: true, envelope };
}

export interface ResolveInstanceWidgetDataArgs {
  widget: RegisteredWidget;
  /** EVERY system the viewer may read (the provider read the catalog AS them). */
  readableSystemIds: readonly string[];
  /** The readable systems after the optional group / mine-only filter. */
  filteredSystemIds: readonly string[];
  runResolve: (args: { systemIds: readonly string[] }) => Promise<unknown>;
  openUrl: () => Promise<string>;
}

/**
 * Resolve an instance-scope widget (`scope: "instance"`) for the viewer: decide
 * with `decideInstanceWidgetAccess` (a viewer who may read no system is denied;
 * a filter that matches nothing is an honest empty result), run the resolver
 * over the allowed ids only, and validate the result against the widget's
 * `dtoSchema` (fail closed). `truncated` is set when the system cap or the
 * widget's own row cap cut the data.
 */
export async function resolveInstanceWidgetData({
  widget,
  readableSystemIds,
  filteredSystemIds,
  runResolve,
  openUrl,
}: ResolveInstanceWidgetDataArgs): Promise<
  { ok: true; envelope: WidgetDataEnvelope } | { ok: false; reason: "no-readable-system" }
> {
  const decision = decideInstanceWidgetAccess({ readableSystemIds, filteredSystemIds });
  if (!decision.allowed) return { ok: false, reason: decision.reason };
  const raw = await runResolve({ systemIds: decision.systemIds });
  const parsed = widget.dtoSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Widget "${widget.qualifiedId}" produced a payload outside its DTO allow-list.`,
    );
  }
  const data = parsed.data as Record<string, unknown>;
  return {
    ok: true,
    envelope: {
      widgetId: widget.qualifiedId,
      data,
      dtoVersion: widget.dtoVersion,
      freshAt: new Date().toISOString(),
      openUrl: await openUrl(),
      truncated: decision.truncatedSystems || (widget.isTruncated?.(data) ?? false),
    },
  };
}

/**
 * Resolve a viewer-scoped widget: decide with `decideViewerWidgetAccess`, run
 * the resolver over no system (it reads AS the viewer) and validate the result
 * against the widget's `dtoSchema` (fail closed).
 */
export async function resolveViewerWidgetData({
  widget,
  principalType,
  runResolve,
  openUrl,
}: {
  widget: RegisteredWidget;
  principalType: EmbedWidgetPrincipal["type"] | undefined;
  runResolve: (args: { systemIds: readonly string[] }) => Promise<unknown>;
  openUrl: () => Promise<string>;
}): Promise<
  { ok: true; envelope: WidgetDataEnvelope } | { ok: false; reason: "not-signed-in" }
> {
  const decision = decideViewerWidgetAccess({ principalType });
  if (!decision.allowed) return { ok: false, reason: decision.reason };
  const raw = await runResolve({ systemIds: [] });
  const parsed = widget.dtoSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Widget "${widget.qualifiedId}" produced a payload outside its DTO allow-list.`,
    );
  }
  const data = parsed.data as Record<string, unknown>;
  return {
    ok: true,
    envelope: {
      widgetId: widget.qualifiedId,
      data,
      dtoVersion: widget.dtoVersion,
      freshAt: new Date().toISOString(),
      openUrl: await openUrl(),
      truncated: widget.isTruncated?.(data) ?? false,
    },
  };
}

/** What the router hands a widget's `resolve` besides the systems. */
export interface WidgetContextInput {
  rpcClient: EmbedWidgetResolveContext["rpcClient"];
  userClient: EmbedWidgetResolveContext["userClient"];
  environment: string;
  environmentId: string | undefined;
  systemNames: ReadonlyMap<string, string>;
  /** Only an instance widget carries the request's filter. */
  instance: boolean;
  filter: { groupId?: string; mineOnly?: boolean } | undefined;
  /** The viewer's preferred locale (BCP 47 tag). */
  locale: string;
  /** Aborted when the host disconnects. */
  signal: AbortSignal | undefined;
  /** Who the widget resolves for. */
  principal: EmbedWidgetPrincipal | undefined;
}

/**
 * Build the context a widget resolves with. The VIEWER's client travels with the
 * service client (widgets must read with `userClient`, see
 * `widget-clients.guard.test.ts`), the environment id is present only when the
 * provider resolved the name, and the filter only for an instance widget.
 */
export function buildWidgetContext({
  systemIds,
  input,
}: {
  systemIds: readonly string[];
  input: WidgetContextInput;
}): EmbedWidgetResolveContext {
  return {
    systemIds,
    rpcClient: input.rpcClient,
    userClient: input.userClient,
    environment: input.environment,
    ...(input.environmentId === undefined ? {} : { environmentId: input.environmentId }),
    ...(input.instance && input.filter !== undefined ? { filter: input.filter } : {}),
    systemNames: input.systemNames,
    locale: input.locale,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
    ...(input.principal === undefined ? {} : { principal: input.principal }),
  };
}

/** De-duplicate entity links by `(entityRef, systemId)`, first wins. */
export function dedupeEntityLinks({ links }: { links: readonly EntityLink[] }): EntityLink[] {
  const seen = new Set<string>();
  const out: EntityLink[] = [];
  for (const link of links) {
    const key = `${link.entityRef}\u0000${link.systemId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(link);
  }
  return out;
}
