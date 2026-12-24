import { pluginMetadata } from "./plugin-metadata";
import {
  createSlot,
  usePluginClient,
  type ExtensionScope,
  type ExtensionReads,
  type Extension,
  type GatedRead,
  type QueryProcedureInput,
  type QueryProcedureName,
  type QueryProcedureOutput,
  type SlotHeading,
  type SlotOrdering,
} from "@checkstack/frontend-api";
import {
  type ClientDefinition,
  type Gate,
  type ProcedureWithMeta,
  type Text,
} from "@checkstack/common";
import type { System } from "./types";
import type { SystemSituation } from "./system-situation";

/**
 * Frontend contract of the system hub page (`/systems/:systemId/:tab?`).
 *
 * catalog OWNS the page and these slots; every domain plugin contributes its
 * own tab (or a section of another plugin's tab), an Overview card, header
 * actions, Settings sections and rail sections. catalog-frontend imports no
 * domain plugin to build the page - it only renders what the slots carry.
 *
 * Rules every contributor follows (see the "System hub" section of the
 * frontend extension-points docs):
 * - `useTabState` issues AT MOST ONE per-system query, ideally the same query
 *   (same TanStack key) the tab body already issues, so probing every tab costs
 *   no extra request on a warm cache and never fans out per item.
 * - A tab is visible when it has content OR (the caller can manage the system
 *   AND the tab is configurable). Overview and Settings are always visible.
 * - A link to a tab that has nothing in it opens the tab with its
 *   `emptyState`; only a tab the caller may not read, or an unknown one, leads
 *   back to Overview.
 * - Counts: `count` is the gray total, `problemCount` the red numerator.
 */

/** URL-safe tab id; becomes `/systems/:systemId/:tab`. */
export type SystemTabId = string;

/** Pattern every tab id must match (URL segment, stable, lowercase). */
export const SYSTEM_TAB_ID_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;

/** Whether `id` is a valid {@link SystemTabId}. */
export function isValidSystemTabId(id: string): boolean {
  return SYSTEM_TAB_ID_PATTERN.test(id);
}

/**
 * Well-known tab ids, so a co-contributor (e.g. maintenance adding a section to
 * the Incidents tab) and deep links agree without importing the owner plugin.
 */
export const SystemTabIds = {
  overview: "overview",
  problems: "problems",
  checks: "checks",
  slos: "slos",
  incidents: "incidents",
  anomalies: "anomalies",
  signals: "signals",
  dependencies: "dependencies",
  dashboards: "dashboards",
  automations: "automations",
  settings: "settings",
} as const;

/** Input of a tab's (or section's) state hook. */
export interface SystemTabStateInput {
  systemId: string;
  /** Global environment picker value; null = all environments. */
  environmentId: string | null;
  /** The caller can manage THIS system (global rule or team grant). */
  canManageSystem: boolean;
}

/** What a tab reports about itself for the tab bar. */
export interface SystemTabState {
  /** false = no content and nothing to configure for this caller: hidden. */
  visible: boolean;
  /** Gray total, e.g. 4 checks. Omit for no count. */
  count?: number;
  /** Red outlined numerator ("1/4"); 0 or omitted renders the total only. */
  problemCount?: number;
  /** Initial load only (TanStack `isLoading`), never background refetches. */
  loading: boolean;
  /** The caller may not read it: a link to the tab must not say "nothing here". */
  denied?: boolean;
  /**
   * The answer leaves out what the caller may not see, so an empty tab says
   * "No incidents you can see".
   */
  partial?: boolean;
}

/** "View all in <global index>" link of a tab, pre-filtered to the system. */
export interface SystemTabGlobalLink {
  /**
   * Resolved path of the global index, pre-filtered to this system when the
   * index supports the shared filter (build it with `systemFilterHref`).
   */
  href: string;
  /** Link text, e.g. "All health checks". */
  label: Text;
  /**
   * Gate of `href`: reuse the TARGET route's own gate, so the link is
   * clickable for exactly the callers the route admits (team-scoped included).
   * A caller who fails it sees the label as plain text. Omit it for an
   * ungated route.
   */
  gate?: Gate;
}

/** Context passed to a tab body and to a tab section. */
export interface SystemTabContext {
  system: System;
  situation: SystemSituation | undefined;
  environmentId: string | null;
  canManageSystem: boolean;
  /** Remaining path after the tab segment (e.g. a check id); null = none. */
  subPath: string | null;
}

/**
 * What the hub shows INSTEAD of the tab body when someone opens a tab that has
 * no content, so no tab renders blank and no link ends elsewhere. The call to
 * action is borrowed from a {@link SystemActionsSlot} contribution, named by
 * the extension itself (not by an id string), so its label, target and access
 * gate come from the one place that already knows who may create the thing
 * (`useProcedureAccess` on the create procedure); with no action visible the
 * text renders alone.
 */
export interface SystemTabEmptyState {
  /** "No health checks yet", or "No open problems" for a list of what is wrong. */
  title: Text;
  /** Plural noun for "No {things} you can see", e.g. "health checks". */
  things: Text;
  /** One sentence on what the tab will show once there is something. */
  description: Text;
  /**
   * The `SystemActionsSlot` extension used as the call to action: the value
   * `ext.metadata(SystemActionsSlot, ...)` returned, declared before the tab.
   * A reference, not an id string, so a typo or a deleted action is a type
   * error. Its (persisted) full id is what the hub matches against the
   * reported actions.
   */
  action?: Extension<typeof SystemActionsSlot>;
}

/** `order`: the platform tabs use 10..90 in steps of 10. */
export interface SystemTabMetadataBase extends SlotOrdering {
  id: SystemTabId;
  label: Text;
  /** "end" pins the tab to the right edge (Settings). */
  pinned?: "end";
  /** Coarse read gate; the tab is hidden for a caller who fails it. */
  gate?: Gate;
  /**
   * In the tab bar of a manager of the system even when empty (with an
   * empty-state call to action). Others get an empty tab only from a link.
   */
  configurable?: boolean;
  /**
   * What the hub renders when the tab (and every section added to it) has no
   * content. Every tab has one: a link can open any tab of any system.
   */
  emptyState: SystemTabEmptyState;
  /** Pure function (no hooks) building the "View all in ..." link. */
  globalLink?: (input: {
    systemId: string;
    systemName: string;
  }) => SystemTabGlobalLink | null;
}

/** Metadata of a {@link SystemTabsSlot} contribution. */
export type SystemTabMetadata =
  | (SystemTabMetadataBase & {
      kind?: "owned";
      /**
       * Hook returning the tab's state. MUST issue at most ONE per-system
       * query (or reuse one the tab body / a badge already issues, so the
       * TanStack key dedupes) - never a list fan-out. The page calls it inside
       * a dedicated probe component per tab, so hook order stays stable.
       */
      useTabState: (input: SystemTabStateInput) => SystemTabState;
    })
  | (SystemTabMetadataBase & {
      /** No data of its own; visible iff any section for this id is. */
      kind: "container";
    });

/** One tab of the system hub: the component is the tab body. */
export const SystemTabsSlot = createSlot<SystemTabContext, SystemTabMetadata>({ plugin: pluginMetadata, id: "system-tabs" });

/** Metadata of a {@link SystemTabSectionsSlot} contribution. */
export interface SystemTabSectionMetadata extends SlotOrdering, Partial<SlotHeading> {
  /** The tab the section renders in (a well-known id or another plugin's). */
  tabId: SystemTabId;
  gate?: Gate;
  /** Same contract as `useTabState`; counts are summed into the tab badge. */
  useSectionState: (input: SystemTabStateInput) => SystemTabState;
}

/** A section a second plugin adds to another plugin's (or a container) tab. */
export const SystemTabSectionsSlot = createSlot<
  SystemTabContext,
  SystemTabSectionMetadata
>({ plugin: pluginMetadata, id: "system-tab-sections" });

/** Context passed to an Overview summary card. */
export interface SystemOverviewCardContext {
  system: System;
  environmentId: string | null;
  /** Href of the owning tab, for the card header link. */
  tabHref: string;
  /**
   * Optional. Report initial loading, tagged with the card's extension id
   * (`sourceId`): the Overview reveals its cards together, so a card that says
   * it is loading is waited for. A card that never calls this counts as settled
   * as soon as it renders something.
   */
  onLoadingChange: (sourceId: string, loading: boolean) => void;
}

/** Metadata of a {@link SystemOverviewCardsSlot} contribution. */
export interface SystemOverviewCardMetadata extends SlotOrdering {
  /** The tab the card summarizes (its header links there). */
  tabId: SystemTabId;
  width: "full" | "half";
  /**
   * Read gate of the card, usually `{ procedure }` of the query it renders.
   * A team grant on the SYSTEM also opens it (see `useHubReadAccess`).
   */
  gate?: Gate;
}

/**
 * Overview summary cards (heartbeat strips, SLO rulers, compact open-incident
 * lists). A card renders nothing when it has nothing to say.
 */
export const SystemOverviewCardsSlot = createSlot<
  SystemOverviewCardContext,
  SystemOverviewCardMetadata
>({ plugin: pluginMetadata, id: "system-overview-cards" });

/** What a {@link SystemActionMetadata.useAction} hook returns. */
export interface SystemActionState {
  visible: boolean;
  label: Text;
  href?: string;
  onSelect?: () => void;
  /** Shows the item disabled with a reason instead of hiding it. */
  disabledReason?: string;
}

/** Metadata of a {@link SystemActionsSlot} contribution. */
export interface SystemActionMetadata extends SlotOrdering {
  /** "menu" = header overflow item; "primary" = banner primary candidate. */
  placement: "menu" | "primary";
  /**
   * `placement: "primary"` only: which candidate the banner shows when several
   * are visible. The HIGHEST `precedence` wins (default 0). Menu items sort by
   * `order` (ascending, inside their group).
   */
  precedence?: number;
  group?: "respond" | "monitor" | "manage" | "danger";
  useAction: (input: {
    system: System;
    situation: SystemSituation | undefined;
  }) => SystemActionState;
}

/**
 * Header overflow actions and banner primary candidates ("Declare incident",
 * "Open INC-208", "New health check", ...). Headless: the page renders the
 * menu from the metadata, the component is not mounted.
 */
export const SystemActionsSlot = createSlot<
  { system: System },
  SystemActionMetadata
>({ plugin: pluginMetadata, id: "system-actions-menu" });

/** Context of a {@link SystemSettingsSectionsSlot} section. */
export interface SystemSettingsSectionContext {
  system: System;
  canManageSystem: boolean;
  isGitOpsLocked: boolean;
}

/**
 * Sections of the hub's Settings tab (ownership and access, assistant memory,
 * notification follows, GitOps provenance, ...).
 */
export const SystemSettingsSectionsSlot = createSlot<
  SystemSettingsSectionContext,
  SlotOrdering & SlotHeading & { gate?: Gate }
>({ plugin: pluginMetadata, id: "system-settings-sections" });

/** Extra right-rail sections (e.g. a future on-call integration). */
export const SystemRailSectionsSlot = createSlot<
  { system: System; situation: SystemSituation | undefined },
  SlotOrdering & SlotHeading
>({ plugin: pluginMetadata, id: "system-rail-sections" });

/**
 * Order the tabs for the tab bar: ascending `order`, `pinned: "end"` tabs last
 * (also by `order`), ties broken by id so the bar is stable.
 */
export function orderSystemTabs<T extends Pick<SystemTabMetadataBase, "id" | "order" | "pinned">>(
  tabs: readonly T[],
): T[] {
  return tabs.toSorted((a, b) => {
    const aEnd = a.pinned === "end" ? 1 : 0;
    const bEnd = b.pinned === "end" ? 1 : 0;
    if (aEnd !== bEnd) return aEnd - bEnd;
    const byOrder = (a.order ?? 0) - (b.order ?? 0);
    if (byOrder !== 0) return byOrder;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Tab visibility rule: content OR (manager AND configurable). Overview and
 * Settings are always visible.
 */
export function isSystemTabVisible({
  id,
  hasContent,
  configurable,
  canManageSystem,
}: {
  id: SystemTabId;
  hasContent: boolean;
  configurable: boolean;
  canManageSystem: boolean;
}): boolean {
  if (id === SystemTabIds.overview || id === SystemTabIds.settings) return true;
  return hasContent || (canManageSystem && configurable);
}

// =============================================================================
// defineSystemTab / defineSystemTabSection
// =============================================================================

/**
 * What a tab's (or section's) state mapper may report. `visible` defaults to
 * `count > 0`; `loading` comes from the query unless the mapper overrides it.
 */
export interface SystemTabStateReport {
  visible?: boolean;
  count?: number;
  problemCount?: number;
  loading?: boolean;
}

/** What the mapper receives: the loaded data (undefined until loaded) and the initial-load flag. */
export interface SystemTabStateArgs<TData> {
  data: TData | undefined;
  /** Initial load only (never background refetches), including access resolution. */
  loading: boolean;
}

/** Options of the single query a tab's badge is derived from. */
export interface SystemTabQueryOptions {
  staleTime?: number;
}

/**
 * A tab state backed by ONE typed query procedure of the owning plugin. The
 * procedure name is checked against the contract, `input` is typed from it, and
 * `state` receives its output. The read access is derived from the procedure.
 */
export interface SystemTabProcedureSource<
  TApi extends ClientDefinition,
  K extends QueryProcedureName<TApi>,
> {
  api: TApi;
  procedure: K;
  /** Builds the query input from the hub's tab input (`systemId`, ...). */
  input: (input: SystemTabStateInput) => QueryProcedureInput<TApi, K>;
  options?: SystemTabQueryOptions;
  /** Maps the loaded data to the tab bar's state. */
  state: (
    args: SystemTabStateArgs<NoInfer<QueryProcedureOutput<TApi, K>>>,
  ) => SystemTabStateReport;
}

/**
 * A tab state whose data is not a single plain oRPC query (a paginated
 * `useAllPagesQuery` read, ...). `access` still names the contract procedure the
 * data comes from, so the read gate stays derived, not hand-typed. `useData` is
 * a hook and must issue at most one per-system query.
 */
export interface SystemTabHookSource<TData> {
  access: ProcedureWithMeta;
  /** A gate-fused read (e.g. `useAllPagesQuery`) of `access`. */
  useData: (input: SystemTabStateInput) => GatedRead<TData>;
  state: (args: SystemTabStateArgs<TData>) => SystemTabStateReport;
}

/** Type-erased source, as the implementation sees either form. */
interface ErasedProcedureSource {
  api: ClientDefinition;
  procedure: string;
  input: (input: SystemTabStateInput) => unknown;
  options?: SystemTabQueryOptions;
  state: (args: SystemTabStateArgs<never>) => SystemTabStateReport;
}
type ErasedSource =
  | ErasedProcedureSource
  | (Omit<SystemTabHookSource<unknown>, "state"> & {
      state: (args: SystemTabStateArgs<never>) => SystemTabStateReport;
    });

/** Resolve the final {@link SystemTabState} from a mapper report. Pure. */
export function resolveSystemTabState({
  report,
  loading,
}: {
  report: SystemTabStateReport;
  loading: boolean;
}): SystemTabState {
  const count = report.count;
  return {
    visible: report.visible ?? (count ?? 0) > 0,
    count,
    problemCount: report.problemCount,
    loading: report.loading ?? loading,
  };
}

function procedureContract({
  api,
  name,
}: {
  api: ClientDefinition;
  name: string;
}): ProcedureWithMeta {
  const contract = api.contract as unknown as Record<
    string,
    ProcedureWithMeta | undefined
  >;
  const procedure = contract[name];
  if (!procedure) {
    throw new Error(
      `defineSystemTab: "${name}" is not a procedure of ${api.pluginId}`,
    );
  }
  return procedure;
}

/**
 * The registry boundary of a procedure source: the ONE place its query client
 * is viewed untyped.
 *
 * Why this cannot be typed further: the typed `defineSystemTab` /
 * `defineSystemTabSection` overloads check `procedure` against the contract
 * (`QueryProcedureName<TApi>`), type `input` from it and type `state` from its
 * output, so a mismatch is a compile error at the declaration. The shared
 * implementation then holds sources of MANY contracts in one slot metadata
 * shape; indexing `usePluginClient(api)` (a mapped type over the contract) by
 * a generic procedure name does not resolve to its `useGatedQuery` signature,
 * so there is no typed expression to call it through. The values reaching this
 * view were produced by the typed overloads, which is what makes it sound.
 */
interface ErasedQueryClient {
  [procedure: string]: {
    useGatedQuery: (
      input: unknown,
      options?: SystemTabQueryOptions & { enabled?: boolean },
    ) => GatedRead<unknown>;
  };
}

/**
 * Build the state hook of a source. The query is gate-fused (derived from the
 * procedure and the SAME input), never fires for an empty system id, and
 * reports `loading` for the initial load only.
 */
function buildStateHook({
  source,
}: {
  source: ErasedSource;
}): (input: SystemTabStateInput) => SystemTabState {
  const mapper = source.state as (
    args: SystemTabStateArgs<unknown>,
  ) => SystemTabStateReport;
  if ("useData" in source) {
    const { useData } = source;
    return function useSystemTabHookState(input) {
      return systemTabStateOfRead({ read: useData(input), mapper });
    };
  }
  const { api, procedure, options } = source;
  return function useSystemTabQueryState(input) {
    // See ErasedQueryClient: the source was checked by the typed overloads.
    const client = usePluginClient(api) as unknown as ErasedQueryClient;
    const read = client[procedure].useGatedQuery(source.input(input), {
      ...options,
      enabled: input.systemId !== "",
    });
    return systemTabStateOfRead({ read, mapper });
  };
}

/**
 * The tab state of a read. PURE. A denied read hides the tab (the caller may
 * not see its content); a FAILED read keeps the tab visible with no count, so
 * its body can say the data could not be loaded (a hidden tab would read as
 * "nothing here"); a ready read goes through the tab's mapper.
 *
 * @public A system tab derives its state from its source read with it.
 */
export function systemTabStateOfRead({
  read,
  mapper,
}: {
  read: GatedRead<unknown>;
  mapper: (args: SystemTabStateArgs<unknown>) => SystemTabStateReport;
}): SystemTabState {
  switch (read.state) {
    case "denied": {
      return { visible: false, loading: false, denied: true };
    }
    case "idle": {
      return { visible: false, loading: false };
    }
    case "error": {
      return { visible: true, loading: false };
    }
    case "loading": {
      return resolveSystemTabState({
        report: mapper({ data: undefined, loading: true }),
        loading: true,
      });
    }
    case "ready": {
      const state = resolveSystemTabState({
        report: mapper({ data: read.data, loading: false }),
        loading: false,
      });
      return read.scope === "visible" ? { ...state, partial: true } : state;
    }
  }
}

/** The contract procedure a source reads. */
function sourceProcedure(source: ErasedSource): ProcedureWithMeta {
  return "useData" in source
    ? source.access
    : procedureContract({ api: source.api, name: source.procedure });
}

/** The read gate of a source: the `{ procedure }` gate of its query. */
function sourceGate(source: ErasedSource): Gate {
  return { procedure: sourceProcedure(source) };
}

type TabBody = NonNullable<Extension<typeof SystemTabsSlot>["load"]>;
type SectionBody = NonNullable<Extension<typeof SystemTabSectionsSlot>["load"]>;

/**
 * Declare an owned system hub tab: its state source (one typed query), body and
 * tab-bar metadata. The read access is DERIVED from the query procedure's
 * contract and the `useTabState` hook is generated, so a tab cannot drift from
 * the call it badges.
 *
 * ```ts
 * defineSystemTab({
 *   scope: ext,
 *   extensionId: "system-tab.anomalies",
 *   id: SystemTabIds.anomalies,
 *   label: "Anomalies",
 *   order: 50,
 *   emptyState: {
 *     title: "No open anomalies",
 *     things: "anomalies",
 *     description: "Nothing on this system is outside its usual range right now.",
 *   },
 *   source: {
 *     api: AnomalyApi,
 *     procedure: "getAnomalies",
 *     input: ({ systemId }) => ({ systemId, state: "anomaly" as const, limit: 10 }),
 *     state: ({ data }) => ({ count: data?.length ?? 0 }),
 *   },
 *   load: () => import("./Body").then((m) => ({ default: m.Body })),
 * });
 * ```
 */
type SystemTabDeclaration = Omit<SystemTabMetadataBase, "gate"> &
  ExtensionReads & {
    scope: ExtensionScope;
    /** Local extension id (the scope adds the plugin prefix). */
    extensionId: string;
    load: TabBody;
  };

export function defineSystemTab<
  TApi extends ClientDefinition,
  K extends QueryProcedureName<TApi>,
>(
  declaration: SystemTabDeclaration & {
    source: SystemTabProcedureSource<TApi, K>;
  },
): Extension<typeof SystemTabsSlot>;
export function defineSystemTab<TData>(
  declaration: SystemTabDeclaration & { source: SystemTabHookSource<TData> },
): Extension<typeof SystemTabsSlot>;
export function defineSystemTab({
  scope,
  extensionId,
  source,
  load,
  reads,
  optionalReads,
  ...metadata
}: SystemTabDeclaration & {
  source: ErasedSource;
}): Extension<typeof SystemTabsSlot> {
  return scope.slot(SystemTabsSlot, {
    id: extensionId,
    load,
    // The source procedure is always a read of the tab (its badge).
    reads: [sourceProcedure(source), ...(reads ?? [])],
    optionalReads,
    metadata: {
      ...metadata,
      gate: sourceGate(source),
      useTabState: buildStateHook({ source }),
    },
  });
}

/**
 * Declare a section a plugin adds to another plugin's tab (or a container): the
 * same derivation as {@link defineSystemTab}, with `tabId` / `order` / `title`.
 * Counts are summed into the tab badge.
 */
type SystemTabSectionDeclaration = Omit<
  SystemTabSectionMetadata,
  "gate" | "useSectionState"
> &
  ExtensionReads & {
    scope: ExtensionScope;
    extensionId: string;
    load: SectionBody;
  };

export function defineSystemTabSection<
  TApi extends ClientDefinition,
  K extends QueryProcedureName<TApi>,
>(
  declaration: SystemTabSectionDeclaration & {
    source: SystemTabProcedureSource<TApi, K>;
  },
): Extension<typeof SystemTabSectionsSlot>;
export function defineSystemTabSection<TData>(
  declaration: SystemTabSectionDeclaration & {
    source: SystemTabHookSource<TData>;
  },
): Extension<typeof SystemTabSectionsSlot>;
export function defineSystemTabSection({
  scope,
  extensionId,
  source,
  load,
  reads,
  optionalReads,
  ...metadata
}: SystemTabSectionDeclaration & {
  source: ErasedSource;
}): Extension<typeof SystemTabSectionsSlot> {
  return scope.slot(SystemTabSectionsSlot, {
    id: extensionId,
    load,
    reads: [sourceProcedure(source), ...(reads ?? [])],
    optionalReads,
    metadata: {
      ...metadata,
      gate: sourceGate(source),
      useSectionState: buildStateHook({ source }),
    },
  });
}
