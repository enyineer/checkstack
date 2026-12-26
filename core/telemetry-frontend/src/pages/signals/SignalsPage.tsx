import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ChevronRight, Radio } from "lucide-react";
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
import { resolveText } from "@checkstack/common";
import {
  Button,
  EmptyState,
  PageLayout,
  SettingsLink,
  Skeleton,
  Tabs,
} from "@checkstack/ui";
import {
  applySignalsFiltersPatch,
  buildSignalsHref,
  readSignalsFilters,
  resolveSignalsTab,
  SignalsExplorerTabSlot,
  telemetrySettingsPage,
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
  const { loading, allowed } = accessApi.useGateAccess(entry.metadata.gate);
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
 * and reports it up. Rendered for every readable tab that declares
 * `useTabCount`, all at once: each count is one cheap backend COUNT, so every
 * tab shows its number on load, not only after it is opened.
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
  const value = count?.count;
  const label = count?.label;
  const problem = count?.problem;
  useEffect(() => {
    onResult({
      id: entry.id,
      count:
        value === undefined || label === undefined
          ? undefined
          : { count: value, label, problem },
    });
  }, [entry.id, value, label, problem, onResult]);
  return null;
}

/** The number on a tab: "54 errors" in red, or a plain total. */
function toTabItemCount(count: SignalsTabCount | undefined) {
  if (!count) return;
  return count.problem
    ? { problems: count.count, problemWord: resolveText(count.label) }
    : { total: count.count, totalNoun: resolveText(count.label) };
}

const EMPTY_OPTIONS: SignalsFilterOptions = {};

/**
 * Explore > Logs, metrics and traces: logs, metrics and traces across streams in one
 * place. The page owns the tabs, the filter chips and the URL state; every tab is a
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
  const [counts, setCounts] = useState<
    Record<string, SignalsTabCount | undefined>
  >({});
  const onCount = useCallback(
    ({ id, count }: { id: string; count: SignalsTabCount | undefined }) =>
      setCounts((previous) =>
        previous[id]?.count === count?.count &&
        previous[id]?.label === count?.label &&
        previous[id]?.problem === count?.problem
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
    label: active === undefined ? undefined : resolveText(active.label),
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
      title="Logs, metrics and traces"
      subtitle="What your systems send, across every stream you can see."
      actions={
        openAsQueryLink ? (
          <Button variant="secondary" asChild>
            <Link to={openAsQueryLink.to} state={openAsQueryLink.state}>
              <ChevronRight className="mr-1.5 h-4 w-4" />
              Open as query
            </Link>
          </Button>
        ) : undefined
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
            title="No logs, metrics or traces you can see"
            description={
              <>
                Ask an administrator for access to a stream, or create one in{" "}
                <SettingsLink page={telemetrySettingsPage} />.
              </>
            }
          />
        )
      ) : (
        <div className="space-y-4">
          <Tabs
            items={visible
              .toSorted((a, b) => (a.order ?? 0) - (b.order ?? 0))
              .map((tab) => ({
                id: tab.kind,
                label: resolveText(tab.label),
                count: toTabItemCount(counts[tab.entry.id]),
              }))}
            value={active.kind}
            onValueChange={(kind) => {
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
