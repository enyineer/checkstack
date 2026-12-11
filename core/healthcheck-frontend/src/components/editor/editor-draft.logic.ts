/**
 * The health check editor's draft model (pure, DOM-free): what the page
 * edits, how it is seeded (a strategy template, a quick-start draft, a saved
 * check), how changing the check type keeps compatible check items, and the
 * name derived from the target. See `editor-draft.logic.test.ts`.
 */
import type {
  AssignmentDefaults,
  CollectorConfigEntry,
  CollectorDto,
  HealthCheckConfiguration,
  HealthCheckStrategyDto,
  StrategyTemplateDto,
} from "@checkstack/healthcheck-common";

/** Everything the page's ONE Save writes to the check itself. */
export interface EditorDraft {
  name: string;
  /** The user typed a name: stop deriving it from the target. */
  nameEdited: boolean;
  /** `undefined` until a type is picked (create). */
  strategyId: string | undefined;
  /** The type chip the draft started from (create only, never stored). */
  templateId?: string;
  intervalSeconds: number;
  strategyConfig: Record<string, unknown>;
  collectors: CollectorConfigEntry[];
  /** "For all systems": the check-level assignment defaults. */
  assignmentDefaults: AssignmentDefaults;
}

export const DEFAULT_INTERVAL_SECONDS = 60;

/** A fresh create draft: no type picked yet. */
export function emptyDraft(): EditorDraft {
  return {
    name: "",
    nameEdited: false,
    strategyId: undefined,
    intervalSeconds: DEFAULT_INTERVAL_SECONDS,
    strategyConfig: {},
    collectors: [],
    assignmentDefaults: {},
  };
}

/** The draft of a saved check (edit mode). */
export function draftFromConfiguration(config: HealthCheckConfiguration): EditorDraft {
  return {
    name: config.name,
    nameEdited: true,
    strategyId: config.strategyId,
    intervalSeconds: config.intervalSeconds,
    strategyConfig: config.config,
    collectors: config.collectors ?? [],
    assignmentDefaults: config.assignmentDefaults ?? {},
  };
}

/** The persisted part of a draft, for dirty tracking (UI-only flags dropped). */
export function persistedDraft(draft: EditorDraft): Omit<EditorDraft, "nameEdited" | "templateId"> {
  return {
    name: draft.name,
    strategyId: draft.strategyId,
    intervalSeconds: draft.intervalSeconds,
    strategyConfig: draft.strategyConfig,
    collectors: draft.collectors,
    assignmentDefaults: draft.assignmentDefaults,
  };
}

/** A check item seeded with its collector's declared default rules. */
export function seedEntry({
  collectorId,
  config,
  collectorDefs,
  newId,
}: {
  collectorId: string;
  config?: Record<string, unknown>;
  collectorDefs: ReadonlyArray<CollectorDto>;
  newId: () => string;
}): CollectorConfigEntry {
  const def = collectorDefs.find((candidate) => candidate.id === collectorId);
  return {
    id: newId(),
    collectorId,
    config: { ...config },
    assertions: def ? structuredClone(def.result.defaults) : [],
  };
}

/** The template a strategy offers for a chip id, or its first/featured one. */
export function findTemplate({
  strategy,
  templateId,
}: {
  strategy: HealthCheckStrategyDto;
  templateId?: string;
}): StrategyTemplateDto | undefined {
  const templates = strategy.templates ?? [];
  if (templateId) return templates.find((template) => template.id === templateId);
  return undefined;
}

/** What {@link applyType} returns: the new draft plus what it changed. */
export interface TypeChange {
  draft: EditorDraft;
  /** Check items the new type cannot run (removed; Undo restores them). */
  removedItems: CollectorConfigEntry[];
  /** Whether the strategy changed (its config was replaced). */
  strategyChanged: boolean;
}

/**
 * Pick (or change) the check type: set the strategy, apply the template's
 * config and starter check items. Check items the new type can still run
 * (their collector is offered for it) are KEPT with their config and rules;
 * the template's items that are not there yet are added with the collector's
 * default rules. A strategy change replaces the strategy config (another
 * schema); the same strategy keeps it and overlays the template config.
 */
export function applyType({
  draft,
  strategy,
  template,
  collectorDefs,
  newId,
}: {
  draft: EditorDraft;
  strategy: HealthCheckStrategyDto;
  template: StrategyTemplateDto | undefined;
  /** The collectors the NEW strategy offers. */
  collectorDefs: ReadonlyArray<CollectorDto>;
  newId: () => string;
}): TypeChange {
  const strategyChanged = draft.strategyId !== strategy.id;
  const offered = new Set(collectorDefs.map((def) => def.id));
  const kept = draft.collectors.filter((entry) => offered.has(entry.collectorId));
  const removedItems = draft.collectors.filter((entry) => !offered.has(entry.collectorId));
  const added: CollectorConfigEntry[] = [];
  for (const item of template?.collectors ?? []) {
    if (!offered.has(item.collectorId)) continue;
    const existing = kept.find((entry) => entry.collectorId === item.collectorId);
    if (existing) continue;
    added.push(
      seedEntry({ collectorId: item.collectorId, config: item.config, collectorDefs, newId }),
    );
  }
  const baseConfig = strategyChanged ? {} : draft.strategyConfig;
  return {
    strategyChanged,
    removedItems,
    draft: {
      ...draft,
      strategyId: strategy.id,
      templateId: template?.id,
      strategyConfig: { ...baseConfig, ...template?.config },
      collectors: [...kept, ...added],
    },
  };
}

/** The structural shape of a quick-start draft (see `quick-start-draft.ts`). */
export interface QuickStartDraftInput {
  strategyId: string;
  templateId?: string;
  name?: string;
  config: Record<string, unknown>;
  collectors: ReadonlyArray<{ collectorId: string; config: Record<string, unknown> }>;
  systemId?: string;
}

/** The create draft a quick start ("Continue in editor") hands over. */
export function draftFromQuickStart({
  quickStart,
  collectorDefs,
  newId,
}: {
  quickStart: QuickStartDraftInput;
  collectorDefs: ReadonlyArray<CollectorDto>;
  newId: () => string;
}): EditorDraft {
  const name = quickStart.name?.trim() ?? "";
  return {
    ...emptyDraft(),
    name,
    nameEdited: name !== "",
    strategyId: quickStart.strategyId,
    templateId: quickStart.templateId,
    strategyConfig: { ...quickStart.config },
    collectors: quickStart.collectors.map((item) =>
      seedEntry({ collectorId: item.collectorId, config: item.config, collectorDefs, newId }),
    ),
  };
}

// --- Derived name -----------------------------------------------------------

const MAX_NAME = 200;

function nameFromUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const path = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
    return `${url.host}${path}`;
  } catch {
    return raw.replace(/^[a-z]+:\/\//i, "");
  }
}

function nameFromConfig(config: Record<string, unknown>): string | undefined {
  const url = config.url;
  if (typeof url === "string" && url.trim()) return nameFromUrl(url.trim());
  const host = [config.host, config.hostname, config.server, config.address].find(
    (value): value is string => typeof value === "string" && value.trim() !== "",
  );
  if (host) {
    const port = config.port;
    const portText = typeof port === "number" || (typeof port === "string" && port.trim()) ? `:${port}` : "";
    const database = typeof config.database === "string" && config.database.trim() ? `/${config.database.trim()}` : "";
    return `${host.trim()}${portText}${database}`;
  }
  return undefined;
}

/**
 * The name a check gets from its target until the user types one: the URL's
 * host and path (`api.example.com/health`) or `host:port`. Looks at the
 * strategy config first, then each check item's config.
 */
export function deriveCheckName({
  strategyConfig,
  collectors,
}: {
  strategyConfig: Record<string, unknown>;
  collectors: ReadonlyArray<{ config: Record<string, unknown> }>;
}): string | undefined {
  for (const config of [strategyConfig, ...collectors.map((entry) => entry.config)]) {
    const name = nameFromConfig(config);
    if (name) return name.slice(0, MAX_NAME);
  }
  return undefined;
}

/**
 * The user edited the name field. Any edit, clearing included, stops the
 * name following the target: re-deriving on an empty field would put the
 * derived name back under the caret, so typing after clearing appended to it
 * ("httpbin.org/jsonMy check"). An empty name is then a normal "required"
 * blocker.
 */
export function withEditedName({ draft, name }: { draft: EditorDraft; name: string }): EditorDraft {
  return { ...draft, name, nameEdited: true };
}

/** Keep the name following the target while the user has not typed one. */
export function withDerivedName(draft: EditorDraft): EditorDraft {
  if (draft.nameEdited) return draft;
  const derived = deriveCheckName(draft) ?? "";
  return derived === draft.name ? draft : { ...draft, name: derived };
}

// --- Cost line --------------------------------------------------------------

function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Runs a day at an interval (0 for a non-positive interval). */
export function runsPerDay(intervalSeconds: number): number {
  return intervalSeconds > 0 ? Math.floor(86_400 / intervalSeconds) : 0;
}

/**
 * The run volume of the assigned systems: runs a day over every environment
 * slice and location of each system, and how that breaks down ("3
 * environments x 2 locations"). `undefined` without systems. The ONE figure
 * both "Where it runs" and the save summary show.
 */
export function runCost({
  intervalSeconds,
  systems,
}: {
  intervalSeconds: number;
  systems: ReadonlyArray<{ environmentSlices: number; locations: number }>;
}): { runsPerDay: number; breakdown: string } | undefined {
  if (systems.length === 0) return undefined;
  const perSlice = runsPerDay(intervalSeconds);
  const total = systems.reduce((sum, system) => sum + system.environmentSlices * system.locations, 0) * perSlice;
  const environments = systems.reduce((sum, system) => sum + system.environmentSlices, 0);
  const locationCounts = new Set(systems.map((system) => system.locations));
  const breakdown =
    locationCounts.size === 1
      ? `${plural(environments, "environment")} x ${plural([...locationCounts][0] ?? 0, "location")}`
      : `across ${plural(systems.length, "system")}`;
  return { runsPerDay: total, breakdown };
}

/**
 * "About 8,640 runs a day (3 environments x 2 locations)". `systems` is the
 * environment slices and locations each assigned system runs; without systems
 * the line is per environment and location.
 */
export function describeRunCost({
  intervalSeconds,
  systems,
}: {
  intervalSeconds: number;
  systems: ReadonlyArray<{ environmentSlices: number; locations: number }>;
}): string {
  const cost = runCost({ intervalSeconds, systems });
  if (!cost) return `About ${formatCount(runsPerDay(intervalSeconds))} runs a day per environment and location.`;
  return `About ${formatCount(cost.runsPerDay)} runs a day (${cost.breakdown}).`;
}
