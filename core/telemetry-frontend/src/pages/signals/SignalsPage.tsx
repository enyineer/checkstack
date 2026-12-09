import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ExternalLink, Radio } from "lucide-react";
import {
  accessApiRef,
  ExtensionComponent,
  useApi,
  useBreadcrumbLabel,
  useCrossAreaLink,
  useGlobalScope,
  useSlotExtensions,
  type SlotExtensionEntry,
} from "@checkstack/frontend-api";
import {
  Button,
  EmptyState,
  PageLayout,
  Skeleton,
  Tabs,
  usePerformance,
} from "@checkstack/ui";
import {
  applySignalsFiltersPatch,
  buildSignalsHref,
  readSignalsFilters,
  resolveSignalsTab,
  SignalsExplorerTabSlot,
  tabsToCount,
  writeSignalsFilters,
  type SignalsExplorerTabContext,
  type SignalsFilterKey,
  type SignalsFilterOptions,
  type SignalsTabCount,
  type SignalsTabCountArgs,
  type SignalsFiltersPatch,
  type SignalsOpenAsQuery,
} from "@checkstack/telemetry-common";
import { SignalsFilterBar } from "./SignalsFilterBar";

type TabEntry = SlotExtensionEntry<typeof SignalsExplorerTabSlot>;

/**
 * Resolves one tab's read gate (global rule OR any team grant on the stream
 * type) and reports it up. Rendered once per registered tab so the hook count
 * per component is constant.
 */
function TabAccessProbe({
  entry,
  onResult,
}: {
  entry: TabEntry;
  onResult: (args: { id: string; loading: boolean; allowed: boolean }) => void;
}): null {
  const accessApi = useApi(accessApiRef);
  const { loading, allowed } = accessApi.useCanAccessType(entry.metadata.access);
  useEffect(() => {
    onResult({ id: entry.id, loading, allowed });
  }, [entry.id, loading, allowed, onResult]);
  return null;
}

function useNoTabCount(
  // The hook contract takes the args; a tab without a count ignores them.
  _args: SignalsTabCountArgs,
): SignalsTabCount | undefined {
  return undefined;
}

/**
 * Mounts one tab's count hook (a single set-based read the stream plugin owns)
 * and reports it up. Rendered only for tabs that declare `useTabCount`; the
 * hook's own `enabled` flag keeps a tab the shell does not want counted yet
 * from reading anything.
 */
function TabCountProbe({
  entry,
  args,
  onResult,
}: {
  entry: TabEntry;
  args: SignalsTabCountArgs;
  onResult: (args: { id: string; count: SignalsTabCount | undefined }) => void;
}): null {
  const useTabCount = entry.metadata.useTabCount ?? useNoTabCount;
  const count = useTabCount(args);
  const total = count?.total;
  const problems = count?.problems;
  useEffect(() => {
    onResult({
      id: entry.id,
      count: total === undefined ? undefined : { total, problems },
    });
  }, [entry.id, total, problems, onResult]);
  return null;
}

const EMPTY_OPTIONS: SignalsFilterOptions = {};

/**
 * Explore > Signals: logs, metrics and traces across streams in one place. The
 * page owns the tabs, the filter chips and the URL state; every tab is a
 * `SignalsExplorerTabSlot` filler contributed by a stream plugin.
 */
export function SignalsPage(): React.ReactElement {
  const { kind: requestedKind } = useParams<{ kind?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const scope = useGlobalScope();
  const crossAreaLink = useCrossAreaLink();
  const entries = useSlotExtensions(SignalsExplorerTabSlot);
  const { isLowPower } = usePerformance();

  const [access, setAccess] = useState<
    Record<string, { loading: boolean; allowed: boolean }>
  >({});
  const onAccess = useCallback(
    ({ id, loading, allowed }: { id: string; loading: boolean; allowed: boolean }) =>
      setAccess((previous) =>
        previous[id]?.loading === loading && previous[id]?.allowed === allowed
          ? previous
          : { ...previous, [id]: { loading, allowed } },
      ),
    [],
  );
  const [counts, setCounts] = useState<
    Record<string, SignalsTabCount | undefined>
  >({});
  const onCount = useCallback(
    ({ id, count }: { id: string; count: SignalsTabCount | undefined }) =>
      setCounts((previous) =>
        previous[id]?.total === count?.total &&
        previous[id]?.problems === count?.problems
          ? previous
          : { ...previous, [id]: count },
      ),
    [],
  );
  const accessLoading = entries.some((entry) => access[entry.id]?.loading ?? true);
  const visible = useMemo(
    () =>
      entries
        .filter((entry) => access[entry.id]?.allowed)
        .map((entry) => ({ ...entry.metadata, entry })),
    [entries, access],
  );
  const active = resolveSignalsTab({ tabs: visible, requestedKind });

  useBreadcrumbLabel({
    routeId: "telemetry.signalsKind",
    label: active?.label,
  });

  const filters = useMemo(
    () => readSignalsFilters({ params: searchParams }),
    [searchParams],
  );
  const setFilters = useCallback(
    (patch: SignalsFiltersPatch) => {
      setSearchParams(
        (previous) =>
          writeSignalsFilters({
            params: previous,
            filters: applySignalsFiltersPatch({
              filters: readSignalsFilters({ params: previous }),
              patch,
            }),
          }),
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // Per-tab state the active filler reports up; reset when the tab changes.
  const [options, setOptions] = useState<SignalsFilterOptions>(EMPTY_OPTIONS);
  const [openAsQuery, setOpenAsQuery] = useState<
    SignalsOpenAsQuery | undefined
  >();
  const [pickerKey, setPickerKey] = useState<SignalsFilterKey | undefined>();
  const activeKind = active?.kind;
  useEffect(() => {
    setOptions(EMPTY_OPTIONS);
    setOpenAsQuery(undefined);
    setPickerKey(undefined);
  }, [activeKind]);

  const scopeSearch = useMemo(() => {
    const keep = new URLSearchParams();
    for (const key of ["env", "from", "to", "refresh"]) {
      const value = searchParams.get(key);
      if (value !== null) keep.set(key, value);
    }
    return keep.toString();
  }, [searchParams]);
  const buildHref = useCallback(
    ({ kind, filters: patch }: { kind: string; filters?: SignalsFiltersPatch }) =>
      buildSignalsHref({
        kind,
        filters: patch,
        keep: new URLSearchParams(scopeSearch),
      }),
    [scopeSearch],
  );

  const from = scope.resolved.start.toISOString();
  const to = scope.resolved.end.toISOString();
  const live = scope.paused === undefined && scope.refreshSeconds > 0;
  // Counts load lazily per tab: the active tab first, the others once it is in
  // (and never on a low-power device).
  const countedTabs = useMemo(
    () =>
      tabsToCount({
        tabIds: visible.map((tab) => tab.entry.id),
        activeId: active?.entry.id,
        activeCounted:
          active !== undefined && counts[active.entry.id] !== undefined,
        isLowPower,
      }),
    [visible, active, counts, isLowPower],
  );
  const context = useMemo<SignalsExplorerTabContext | undefined>(
    () =>
      activeKind === undefined
        ? undefined
        : {
            kind: activeKind,
            filters,
            setFilters,
            environmentId: scope.environmentId,
            from,
            to,
            live,
            refreshSeconds: scope.refreshSeconds,
            pickerKey,
            reportFilterOptions: setOptions,
            setOpenAsQuery,
            buildHref,
          },
    [
      activeKind,
      filters,
      setFilters,
      pickerKey,
      scope.environmentId,
      from,
      to,
      live,
      scope.refreshSeconds,
      buildHref,
    ],
  );

  const openAsQueryLink = openAsQuery ? crossAreaLink(openAsQuery.href) : undefined;

  return (
    <PageLayout
      title="Signals"
      subtitle="Logs, metrics and traces across every stream you can read"
      actions={
        openAsQueryLink ? (
          <Button variant="secondary" asChild>
            <Link to={openAsQueryLink.to} state={openAsQueryLink.state}>
              <ExternalLink className="mr-1.5 h-4 w-4" />
              Open as query
            </Link>
          </Button>
        ) : (
          <Button variant="secondary" disabled>
            <ExternalLink className="mr-1.5 h-4 w-4" />
            Open as query
          </Button>
        )
      }
    >
      {entries.map((entry) => (
        <TabAccessProbe key={entry.id} entry={entry} onResult={onAccess} />
      ))}
      {visible
        .filter((tab) => tab.useTabCount !== undefined)
        .map((tab) => (
          <TabCountProbe
            key={tab.entry.id}
            entry={tab.entry}
            args={{
              filters,
              from,
              to,
              environmentId: scope.environmentId,
              enabled: countedTabs.has(tab.entry.id),
            }}
            onResult={onCount}
          />
        ))}
      {active === undefined ? (
        accessLoading ? (
          <div className="space-y-2" aria-busy="true">
            <Skeleton variant="row" />
            <Skeleton variant="row" />
          </div>
        ) : (
          <EmptyState
            icon={<Radio className="h-8 w-8" />}
            title="No signals to explore"
            description="You cannot read any log, metric or trace stream yet. Ask an admin for access to a stream, or create one under Settings > Organization."
          />
        )
      ) : (
        <div className="space-y-4">
          <Tabs
            items={visible
              .toSorted((a, b) => a.order - b.order)
              .map((tab) => ({
                id: tab.kind,
                label: tab.label,
                count: counts[tab.entry.id],
              }))}
            activeTab={active.kind}
            onTabChange={(kind) => {
              const target = buildSignalsHref({ kind });
              const search = searchParams.toString();
              void navigate(`${target}${search ? `?${search}` : ""}`);
            }}
          />
          <SignalsFilterBar
            filters={filters}
            supported={active.supportedFilters}
            options={options}
            onChange={setFilters}
            onPickerKeyChange={setPickerKey}
          />
          {context && (
            <ExtensionComponent
              key={active.entry.id}
              extension={active.entry}
              context={context}
            />
          )}
        </div>
      )}
    </PageLayout>
  );
}
