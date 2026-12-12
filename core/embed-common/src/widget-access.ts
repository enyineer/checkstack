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
