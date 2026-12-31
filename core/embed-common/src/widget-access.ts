/**
 * The handler-enforced access decision for `embed.resolveWidgetData`.
 *
 * `resolveWidgetData` takes a HOST entity reference, not a Checkstack system id,
 * so no declarative `instanceAccess` mode can name the system(s) the widget
 * binds to (a `parent`/`parentRecord` mode needs the parent id in the input, and
 * the id is only known after the entity ref is resolved inside the handler).
 * The per-viewer check is therefore ENFORCED IN THE HANDLER through this pure
 * function, which `resolveWidgetData` calls with the widget's bound system ids
 * and the caller's readable system ids. `.claude/rules/rlac.md` requires exactly
 * this: a pure decision function plus a behavioral test per principal kind.
 */
export interface WidgetDataAccessInput {
  /** The catalog system ids the widget's data source binds to. */
  widgetSystemIds: readonly string[];
  /** The catalog system ids the caller may read (resolved by the handler). */
  readableSystemIds: readonly string[];
}

/** Why a widget's data was refused. */
export type WidgetDataDeniedReason =
  /** The widget binds to no system the caller's entity ref resolves to. */
  | "not-linked"
  /** The widget binds to systems, but the caller may read none of them. */
  | "no-readable-system";

export type WidgetDataAccessDecision =
  | {
      allowed: true;
      /** The system ids the widget may surface, in binding order, de-duplicated. */
      systemIds: string[];
      /** How many bound systems were dropped because the caller may not read them. */
      hiddenCount: number;
    }
  | { allowed: false; reason: WidgetDataDeniedReason };

/**
 * Decide whether a viewer may see a widget's data, and for which systems.
 *
 * - no bound system: `not-linked` (nothing to show);
 * - no readable intersection: `no-readable-system` (deny, never an empty DTO);
 * - otherwise: the intersection, with `hiddenCount` counting the dropped systems.
 */
export function decideWidgetDataAccess({
  widgetSystemIds,
  readableSystemIds,
}: WidgetDataAccessInput): WidgetDataAccessDecision {
  const uniqueBound = [...new Set(widgetSystemIds)];
  if (uniqueBound.length === 0) return { allowed: false, reason: "not-linked" };
  const readable = new Set(readableSystemIds);
  const visible = uniqueBound.filter((id) => readable.has(id));
  if (visible.length === 0) return { allowed: false, reason: "no-readable-system" };
  return {
    allowed: true,
    systemIds: visible,
    hiddenCount: uniqueBound.length - visible.length,
  };
}

/**
 * The most systems an instance-scope widget resolves over. A bound keeps the
 * per-widget read set-based and finite; the decision flags the cut so the
 * envelope can say the result is partial.
 */
export const INSTANCE_SYSTEM_CAP = 2000;

export interface InstanceWidgetAccessInput {
  /**
   * EVERY catalog system id the caller may read, as resolved by the host's
   * entity-link provider AS the caller. A service principal has no viewer
   * scope, so it resolves to an empty list here.
   */
  readableSystemIds: readonly string[];
  /** The readable ids after the optional group / mine-only filter. */
  filteredSystemIds: readonly string[];
}

export type InstanceWidgetAccessDecision =
  | {
      allowed: true;
      /** The ids to resolve over: filtered, readable only, de-duplicated, capped. */
      systemIds: string[];
      /** True when {@link INSTANCE_SYSTEM_CAP} cut the list. */
      truncatedSystems: boolean;
    }
  | { allowed: false; reason: "no-readable-system" };

/**
 * Decide an instance-scope widget (`scope: "instance"`).
 *
 * - the caller may read NO system (a user with neither a global rule nor a team
 *   grant, or a service principal): denied, never an empty widget;
 * - otherwise allowed over the filtered ids INTERSECTED with the readable ids
 *   (a provider can never widen access). An empty filtered set is an honest
 *   empty result (a group without systems), NOT a denial.
 */
export function decideInstanceWidgetAccess({
  readableSystemIds,
  filteredSystemIds,
}: InstanceWidgetAccessInput): InstanceWidgetAccessDecision {
  const readable = new Set(readableSystemIds);
  if (readable.size === 0) return { allowed: false, reason: "no-readable-system" };
  const visible = [...new Set(filteredSystemIds)].filter((id) => readable.has(id));
  const truncatedSystems = visible.length > INSTANCE_SYSTEM_CAP;
  return {
    allowed: true,
    systemIds: truncatedSystems ? visible.slice(0, INSTANCE_SYSTEM_CAP) : visible,
    truncatedSystems,
  };
}

/**
 * Decide a viewer-scoped widget (`viewerScoped`): its data belongs to no
 * system (for example the viewer's readable dashboards), so there is no system
 * to check. The widget reads AS the viewer, so only a person or an application
 * gets it; an anonymous or service caller is denied.
 */
export function decideViewerWidgetAccess({
  principalType,
}: {
  principalType: "user" | "application" | "service" | undefined;
}): { allowed: true } | { allowed: false; reason: "not-signed-in" } {
  return principalType === "user" || principalType === "application"
    ? { allowed: true }
    : { allowed: false, reason: "not-signed-in" };
}
