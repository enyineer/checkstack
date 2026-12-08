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
import { Button, EmptyState, PageLayout, Skeleton, Tabs } from "@checkstack/ui";
import {
  applySignalsFiltersPatch,
  buildSignalsHref,
  readSignalsFilters,
  resolveSignalsTab,
  SignalsExplorerTabSlot,
  writeSignalsFilters,
  type SignalsExplorerTabContext,
  type SignalsFilterOptions,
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
  const activeKind = active?.kind;
  useEffect(() => {
    setOptions(EMPTY_OPTIONS);
    setOpenAsQuery(undefined);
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
            reportFilterOptions: setOptions,
            setOpenAsQuery,
            buildHref,
          },
    [
      activeKind,
      filters,
      setFilters,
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
              .map((tab) => ({ id: tab.kind, label: tab.label }))}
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
