/**
 * Data model of the editor's single "Add" dialog. Tabs, the items each tab
 * lists, which tabs an add point offers, search, grouping and keyboard
 * movement are all plain data and pure functions, so the dialog component is a
 * thin renderer and the rules are unit-tested directly.
 *
 * Extension seam: a new tab (for example purpose-specific "Outcomes") is one
 * more {@link AddTabId}, one entry in {@link ADD_TABS} naming the add points it
 * is offered at, one item source in {@link ADD_ITEM_SOURCES}, and (when it adds
 * a new kind of thing) one more {@link AddPayload} variant the add point
 * handles. A narrowing filter (for example "only what applies to the picked
 * target") is an {@link AddItemFilter} passed to {@link visibleAddItems}; no
 * tab or component needs restructuring for either.
 *
 * Kept free of React and `@checkstack/ui` runtime imports (the UI barrel pulls
 * Monaco, which bun's test runner cannot load).
 */
import type {
  ActionInfo,
  Target,
  TargetDimension,
  TriggerInfo,
  OutcomeInfo,
  TriggerOutcomeInfo,
} from "@checkstack/automation-common";
import type { LucideIconName } from "@checkstack/ui";
import { ACTION_KIND_META, type ActionKind } from "./action-helpers";
import {
  CONDITION_KIND_GROUPS,
  CONDITION_KIND_META,
  type ConditionKind,
  type ConditionKindGroup,
} from "./condition-kind";
import {
  offersOutcomeCondition,
  offersOutcomeTrigger,
  targetFitsDimensions,
} from "./outcomes.logic";

/** Where in the automation the dialog was opened from. */
export type AddPoint = "triggers" | "conditions" | "actions";

export type AddTabId =
  | "outcomes"
  | "triggers"
  | "conditions"
  | "actions"
  | "building-blocks";

/** What picking an item creates; the add point turns it into a draft change. */
export type AddPayload =
  | { type: "trigger"; event: string }
  | { type: "outcome-trigger"; event: string; target?: Target }
  | { type: "outcome-condition"; outcomeId: string; target?: Target }
  | { type: "condition"; kind: ConditionKind }
  | { type: "provider-action"; qualifiedId: string }
  | { type: "action-kind"; kind: ActionKind };

export interface AddItemField {
  name: string;
  description?: string;
  required: boolean;
}

export interface AddItem {
  /** Unique within its tab. */
  id: string;
  tab: AddTabId;
  label: string;
  description?: string;
  /** Group heading in the list. */
  category: string;
  icon: LucideIconName;
  /** Extra words search matches (qualified id, owner plugin, ...). */
  keywords: string[];
  /** Small facts shown in the preview ("Plugin", "Produces", ...). */
  facts: Array<{ label: string; value: string }>;
  /** Top-level settings the item asks for, from its config schema. */
  fields: AddItemField[];
  payload: AddPayload;
  /** Outcome items: the target dimensions the outcome accepts. */
  targetDimensions?: readonly TargetDimension[];
}

export interface AddTabSpec {
  id: AddTabId;
  label: string;
  /** Add points this tab is offered at. */
  addPoints: readonly AddPoint[];
  searchPlaceholder: string;
  emptyText: string;
}

/**
 * The tabs, in display order. Adding inside actions offers Actions, Building
 * blocks and Conditions (a condition there becomes a condition step that stops
 * the run unless it holds).
 */
export const ADD_TABS: readonly AddTabSpec[] = [
  {
    id: "outcomes",
    label: "Outcomes",
    addPoints: ["triggers", "conditions", "actions"],
    searchPlaceholder: "Search outcomes",
    emptyText: "No matching outcomes. Clear the target or look in the other tabs.",
  },
  {
    id: "triggers",
    label: "Advanced: events",
    addPoints: ["triggers"],
    searchPlaceholder: "Search events",
    emptyText: "No matching events.",
  },
  {
    id: "conditions",
    label: "Conditions",
    addPoints: ["conditions", "actions"],
    searchPlaceholder: "Search conditions",
    emptyText: "No matching conditions.",
  },
  {
    id: "actions",
    label: "Actions",
    addPoints: ["actions"],
    searchPlaceholder: "Search actions",
    emptyText: "No matching actions. Looking for choose, repeat or delay? Check Building blocks.",
  },
  {
    id: "building-blocks",
    label: "Building blocks",
    addPoints: ["actions"],
    searchPlaceholder: "Search building blocks",
    emptyText: "No matching building blocks.",
  },
];

/**
 * Tab each add point opens on. Triggers and conditions open on Outcomes when
 * this instance has any (else on the generic tab); actions open on Actions.
 */
const DEFAULT_TAB: Record<AddPoint, AddTabId> = {
  triggers: "outcomes",
  conditions: "outcomes",
  actions: "actions",
};

/** The tab used when the preferred default has nothing to offer. */
const FALLBACK_TAB: Record<AddPoint, AddTabId> = {
  triggers: "triggers",
  conditions: "conditions",
  actions: "actions",
};

/**
 * Tabs offered at an add point, in display order. With the registry, the
 * Outcomes tab is left out when this instance registers no outcome that
 * applies at the add point (it would always be empty).
 */
export function tabsForAddPoint({
  addPoint,
  context,
}: {
  addPoint: AddPoint;
  context?: Omit<AddItemSourceContext, "addPoint">;
}): AddTabSpec[] {
  return ADD_TABS.filter(
    (tab) =>
      tab.addPoints.includes(addPoint) &&
      (tab.id !== "outcomes" ||
        !context ||
        ADD_ITEM_SOURCES.outcomes({ ...context, addPoint }).length > 0),
  );
}

/** The tab preselected when the dialog opens at an add point. */
export function defaultTabFor({
  addPoint,
  context,
}: {
  addPoint: AddPoint;
  /** With the registry, an empty preferred tab falls back to the generic one. */
  context?: Omit<AddItemSourceContext, "addPoint">;
}): AddTabId {
  const preferred = DEFAULT_TAB[addPoint];
  if (
    context &&
    preferred === "outcomes" &&
    ADD_ITEM_SOURCES.outcomes({ ...context, addPoint }).length === 0
  ) {
    return FALLBACK_TAB[addPoint];
  }
  return preferred;
}

/**
 * Action kinds that are flow / structure rather than a call to a provider:
 * every kind except `action`. Shown in the Building blocks tab, grouped by
 * what they do.
 */
export const BUILDING_BLOCK_GROUPS: ReadonlyArray<{
  category: string;
  kinds: readonly ActionKind[];
}> = [
  { category: "Flow", kinds: ["choose", "sequence", "parallel", "repeat"] },
  { category: "Timing", kinds: ["delay", "wait_for_trigger", "wait_until"] },
  { category: "Control", kinds: ["condition", "stop"] },
  { category: "Data", kinds: ["variables", "set_subject", "find_artifact", "close_artifact"] },
];

export function isBuildingBlockKind(kind: ActionKind): boolean {
  return kind !== "action";
}

const CONDITION_GROUP_ORDER: readonly ConditionKindGroup[] = CONDITION_KIND_GROUPS;

/** Sentence case for registry labels that are stored lower case. */
export function sentenceCase(text: string): string {
  return text.length === 0 ? text : text[0]!.toUpperCase() + text.slice(1);
}

interface JsonSchemaLike {
  properties?: Record<string, { title?: unknown; description?: unknown; "x-hidden"?: unknown }>;
  required?: unknown;
}

/** Top-level settings of a JSON Schema, for the preview. */
export function schemaFields(schema: unknown): AddItemField[] {
  if (!schema || typeof schema !== "object") return [];
  const { properties, required } = schema as JsonSchemaLike;
  if (!properties || typeof properties !== "object") return [];
  const requiredSet = new Set(
    Array.isArray(required) ? required.filter((r) => typeof r === "string") : [],
  );
  return Object.entries(properties)
    .filter(([, prop]) => prop && prop["x-hidden"] !== true)
    .map(([key, prop]) => ({
      name: typeof prop.title === "string" ? prop.title : key,
      description: typeof prop.description === "string" ? prop.description : undefined,
      required: requiredSet.has(key),
    }));
}

/** Registry data the item sources read. */
export interface AddItemSourceContext {
  triggers: readonly TriggerInfo[];
  /**
   * Registered outcomes (`listOutcomes`). When given, the Outcomes tab's
   * condition entries come from here (condition-only outcomes included);
   * without it they are read off the outcome triggers.
   */
  outcomes?: readonly OutcomeInfo[];
  actions: readonly ActionInfo[];
  /**
   * Where the dialog was opened. The Outcomes tab lists trigger labels at
   * the triggers add point and condition labels everywhere else.
   */
  addPoint?: AddPoint;
}

const byCategoryThenLabel = (a: AddItem, b: AddItem): number =>
  a.category.localeCompare(b.category) || a.label.localeCompare(b.label);

/** Where each tab's items come from. */
export const ADD_ITEM_SOURCES: Record<
  AddTabId,
  (context: AddItemSourceContext) => AddItem[]
> = {
  outcomes: ({ triggers, outcomes, addPoint = "triggers" }) => {
    const asCondition = addPoint !== "triggers";
    if (asCondition && outcomes !== undefined) {
      return outcomes
        .filter((outcome) => outcome.condition)
        .map((outcome) => outcomeConditionItem(outcome))
        .toSorted(byCategoryThenLabel);
    }
    return triggers
      .flatMap((trigger) => {
        if (trigger.outcome === undefined) {
          // A plain trigger its plugin lists with the outcomes (e.g. Problem
          // opened). It is a trigger only, never a condition.
          return !asCondition && isListedWithOutcomes(trigger)
            ? [eventItem({ trigger, tab: "outcomes" })]
            : [];
        }
        const offered = asCondition
          ? offersOutcomeCondition(trigger)
          : offersOutcomeTrigger(trigger);
        return offered
          ? [outcomeItem({ trigger, outcome: trigger.outcome, asCondition })]
          : [];
      })
      .toSorted(byCategoryThenLabel);
  },
  // Generic events: every registered trigger that is neither an outcome nor
  // listed with the outcomes by its plugin.
  triggers: ({ triggers }) =>
    triggers
      .filter((trigger) => trigger.outcome === undefined && !isListedWithOutcomes(trigger))
      .map((trigger) => eventItem({ trigger, tab: "triggers" }))
      .toSorted(byCategoryThenLabel),
  conditions: () =>
    [
      ...CONDITION_GROUP_ORDER,
      // A group added later still shows, after the known ones.
      ...new Set(
        Object.values(CONDITION_KIND_META)
          .map((meta) => meta.group)
          .filter((group) => !CONDITION_GROUP_ORDER.includes(group)),
      ),
    ].flatMap((group) =>
      Object.values(CONDITION_KIND_META)
        .filter((meta) => meta.group === group)
        .map(
          (meta): AddItem => ({
            id: meta.kind,
            tab: "conditions",
            label: sentenceCase(meta.label),
            description: meta.description,
            category: group,
            icon: meta.icon,
            keywords: [meta.kind, group],
            facts: [],
            fields: [],
            payload: { type: "condition", kind: meta.kind },
          }),
        ),
    ),
  actions: ({ actions }) =>
    actions
      .map((action): AddItem => ({
        id: action.qualifiedId,
        tab: "actions",
        label: action.displayName,
        description: action.description,
        category: action.category,
        icon: "Zap",
        keywords: [action.qualifiedId, action.ownerPluginId, action.category],
        facts: [
          { label: "Plugin", value: action.ownerPluginId },
          ...(action.produces ? [{ label: "Produces", value: action.produces }] : []),
        ],
        fields: schemaFields(action.configSchema),
        payload: { type: "provider-action", qualifiedId: action.qualifiedId },
      }))
      .toSorted(byCategoryThenLabel),
  "building-blocks": () =>
    BUILDING_BLOCK_GROUPS.flatMap(({ category, kinds }) =>
      kinds.map((kind): AddItem => {
        const meta = ACTION_KIND_META[kind];
        return {
          id: kind,
          tab: "building-blocks",
          label: meta.label,
          description: meta.description,
          category,
          icon: meta.icon,
          keywords: [kind, category],
          facts: [],
          fields: [],
          payload: { type: "action-kind", kind },
        };
      }),
    ),
};

/**
 * Whether a plain (non-outcome) trigger is listed in the Outcomes tab rather
 * than under the advanced events: its plugin declares `pickerGroup: "outcomes"`
 * on the trigger definition.
 */
export function isListedWithOutcomes(trigger: TriggerInfo): boolean {
  return trigger.outcome === undefined && trigger.pickerGroup === "outcomes";
}

/**
 * A plain trigger entry. In the Outcomes tab it carries no target dimensions,
 * so it stays listed while no target is picked and is hidden by the
 * target-first filter once one is (it fires for every system, it does not
 * take a target).
 */
function eventItem({ trigger, tab }: { trigger: TriggerInfo; tab: AddTabId }): AddItem {
  return {
    id: trigger.qualifiedId,
    tab,
    label: trigger.displayName,
    description: trigger.description,
    category: trigger.category,
    icon: tab === "outcomes" ? "Target" : "Zap",
    keywords: [trigger.qualifiedId, trigger.ownerPluginId, trigger.category],
    facts: [
      { label: "Plugin", value: trigger.ownerPluginId },
      ...(trigger.contextKeyLabel ? [{ label: "Runs per", value: trigger.contextKeyLabel }] : []),
    ],
    fields: schemaFields(trigger.configSchema),
    payload: { type: "trigger", event: trigger.qualifiedId },
    ...(tab === "outcomes" ? { targetDimensions: [] } : {}),
  };
}

/** Narrows the list (e.g. the target-first filter). All must pass. */
export type AddItemFilter = (item: AddItem) => boolean;

/**
 * Target-first filter: keep only outcome items whose target dimensions cover
 * every dimension the picked target uses. Items without dimensions (other
 * tabs) pass.
 */
export function outcomeTargetFilter(target: Target | undefined): AddItemFilter {
  return (item) =>
    item.targetDimensions === undefined ||
    targetFitsDimensions({ target, dimensions: item.targetDimensions });
}

/** Domain heading of an outcome ("health" -> "Health"). */
function domainHeading(domain: string): string {
  return sentenceCase(domain.replaceAll(/[_-]/g, " "));
}

/** An Outcomes tab condition entry from the outcome catalogue. */
function outcomeConditionItem(outcome: OutcomeInfo): AddItem {
  return {
    id: outcome.qualifiedId,
    tab: "outcomes",
    label: outcome.conditionLabel ?? outcome.label,
    description: outcome.description === outcome.label ? undefined : outcome.description,
    category: domainHeading(outcome.domain),
    icon: "Funnel",
    keywords: [
      outcome.qualifiedId,
      outcome.ownerPluginId,
      outcome.domain,
      outcome.label,
      ...(outcome.conditionLabel ? [outcome.conditionLabel] : []),
    ],
    facts: [
      { label: "Plugin", value: outcome.ownerPluginId },
      { label: "Targets", value: outcome.targetDimensions.join(", ") },
      ...(outcome.conditionOnly ? [{ label: "Kind", value: "condition only" }] : []),
    ],
    fields: schemaFields(outcome.paramsSchema),
    payload: { type: "outcome-condition", outcomeId: outcome.qualifiedId },
    targetDimensions: outcome.targetDimensions,
  };
}

/** One Outcomes tab entry: the trigger label, or the condition label. */
function outcomeItem({
  trigger,
  outcome,
  asCondition,
}: {
  trigger: TriggerInfo;
  outcome: TriggerOutcomeInfo;
  asCondition: boolean;
}): AddItem {
  const label = asCondition ? (outcome.conditionLabel ?? trigger.displayName) : trigger.displayName;
  return {
    id: trigger.qualifiedId,
    tab: "outcomes",
    label,
    description: trigger.description === trigger.displayName ? undefined : trigger.description,
    category: domainHeading(outcome.domain),
    icon: asCondition ? "Funnel" : "Target",
    keywords: [
      trigger.qualifiedId,
      trigger.ownerPluginId,
      outcome.domain,
      trigger.displayName,
      ...(outcome.conditionLabel ? [outcome.conditionLabel] : []),
    ],
    facts: [
      { label: "Plugin", value: trigger.ownerPluginId },
      { label: "Targets", value: outcome.targetDimensions.join(", ") },
      ...(asCondition ? [] : [{ label: "Kind", value: outcome.shape === "state" ? "state change" : "event" }]),
    ],
    fields: schemaFields(trigger.configSchema),
    payload: asCondition
      ? { type: "outcome-condition", outcomeId: trigger.qualifiedId }
      : { type: "outcome-trigger", event: trigger.qualifiedId },
    targetDimensions: outcome.targetDimensions,
  };
}

export function matchesQuery({ item, query }: { item: AddItem; query: string }): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.label, item.description ?? "", item.category, ...item.keywords].some(
    (text) => text.toLowerCase().includes(q),
  );
}

/** Items of a tab that pass the search and every filter, in display order. */
export function visibleAddItems({
  tab,
  context,
  query,
  filters = [],
}: {
  tab: AddTabId;
  context: AddItemSourceContext;
  query: string;
  filters?: readonly AddItemFilter[];
}): AddItem[] {
  return ADD_ITEM_SOURCES[tab](context).filter(
    (item) => matchesQuery({ item, query }) && filters.every((keep) => keep(item)),
  );
}

/** Group a (display-ordered) list under its categories, keeping order. */
export function groupAddItems(
  items: readonly AddItem[],
): Array<{ category: string; items: AddItem[] }> {
  const groups: Array<{ category: string; items: AddItem[] }> = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.category === item.category) last.items.push(item);
    else {
      const existing = groups.find((group) => group.category === item.category);
      if (existing) existing.items.push(item);
      else groups.push({ category: item.category, items: [item] });
    }
  }
  return groups;
}

/** Flatten groups back to the order the list shows (arrow-key order). */
export function displayOrder(items: readonly AddItem[]): AddItem[] {
  return groupAddItems(items).flatMap((group) => group.items);
}

/**
 * Move the highlight by `delta` through `ids` (wrapping). An unknown or empty
 * current id starts from the first (down) or last (up) entry.
 */
export function moveHighlight({
  ids,
  current,
  delta,
}: {
  ids: readonly string[];
  current: string | undefined;
  delta: number;
}): string | undefined {
  if (ids.length === 0) return undefined;
  const index = current === undefined ? -1 : ids.indexOf(current);
  if (index === -1) return delta >= 0 ? ids[0] : ids.at(-1);
  const next = (((index + delta) % ids.length) + ids.length) % ids.length;
  return ids[next];
}

/** Keep the highlight on a visible item; fall back to the first. */
export function settleHighlight({
  ids,
  current,
}: {
  ids: readonly string[];
  current: string | undefined;
}): string | undefined {
  if (current !== undefined && ids.includes(current)) return current;
  return ids[0];
}
