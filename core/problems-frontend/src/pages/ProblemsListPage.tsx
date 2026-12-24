import { Link, useSearchParams } from "react-router";
import { ScopedResourcePicker } from "@checkstack/auth-frontend";
import { IaNodes, iaNodeLanding } from "@checkstack/common";
import { readyData, useGlobalScopeOptional, usePluginClient } from "@checkstack/frontend-api";
import { ProblemsApi } from "@checkstack/problems-common";
import {
  Button,
  PageLayout,
  SearchInput,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useDebouncedValue,
} from "@checkstack/ui";
import { ProblemsList } from "../components/ProblemsList";
import {
  PROBLEM_STATES_BY_VIEW,
  parseProblemsFilters,
  withProblemsFilters,
  type ProblemsView,
} from "../logic/problems-filters.logic";

export type View = ProblemsView;
export {
  PROBLEMS_VIEW_PARAM,
  parseProblemsView,
} from "../logic/problems-filters.logic";

const VIEW_OPTIONS: Array<{ value: View; label: string }> = [
  { value: "active", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];

/** The Monitors area (an IA constant: problems imports no health-check package). */
const MONITORS_HREF = iaNodeLanding(IaNodes.monitors);

/** The catalog's system resource type (a string id: problems imports no catalog package). */
const SYSTEM_RESOURCE_TYPE = "catalog.system";

const ALL_KINDS = "__all__";

/**
 * Every problem the caller can read. The top-bar environment narrows it to
 * that environment plus problems not tied to one.
 */
export function ProblemsListPage() {
  // The view, system and kind live in the URL (`?state=closed&system=...`)
  // so a filtered list can be shared, bookmarked and survives a reload.
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = parseProblemsFilters({ searchParams });
  const { view, systemId, kindId, search } = filters;
  const update = (patch: Partial<typeof filters>) =>
    setSearchParams(
      (prev) =>
        withProblemsFilters({ searchParams: prev, filters: { ...parseProblemsFilters({ searchParams: prev }), ...patch } }),
      { replace: true },
    );
  const client = usePluginClient(ProblemsApi);
  const kinds = readyData(client.listProblemKinds.useGatedQuery({}));
  const scope = useGlobalScopeOptional();
  const environmentId = scope?.environmentId ?? undefined;
  // Typed text reaches the server once the typing pauses.
  const searched = useDebouncedValue(search?.trim() || undefined, 250);
  const filtered =
    systemId !== undefined || kindId !== undefined || searched !== undefined;
  return (
    <PageLayout
      title="Problems"
      subtitle="Things that went wrong, from the moment they start until they are over."
      actions={
        <SegmentedControl
          value={view}
          options={VIEW_OPTIONS}
          onValueChange={(next: View) => update({ view: next })}
          size="sm"
          ariaLabel="Which problems"
        />
      }
    >
      <div className="mb-4 grid gap-2 sm:grid-cols-3" data-testid="problems-filters">
        <SearchInput
          what="problems"
          value={search ?? ""}
          maxLength={200}
          onValueChange={(next) => update({ search: next || undefined })}
        />
        <ScopedResourcePicker
          resourceType={SYSTEM_RESOURCE_TYPE}
          action="read"
          noun="system"
          placeholder="Any system"
          ariaLabel="Filter by system"
          value={systemId ?? null}
          onValueChange={(next) => update({ systemId: next ?? undefined })}
        />
        <Select
          value={kindId ?? ALL_KINDS}
          onValueChange={(next) => update({ kindId: next === ALL_KINDS ? undefined : next })}
        >
          <SelectTrigger aria-label="Filter by kind">
            <SelectValue placeholder="Any kind" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_KINDS}>Any kind</SelectItem>
            {(kinds ?? []).map((kind) => (
              <SelectItem key={kind.kindId} value={kind.kindId}>
                {kind.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <ProblemsList
        states={PROBLEM_STATES_BY_VIEW[view]}
        countView={view}
        {...(systemId ? { systemIds: [systemId] } : {})}
        {...(kindId ? { kindIds: [kindId] } : {})}
        {...(searched ? { search: searched } : {})}
        {...(environmentId ? { environmentId } : {})}
        limit={100}
        emptyTitle={view === "active" ? "No open problems" : "No problems"}
        emptyDescription={
          filtered
            ? "No problems match these filters. Clear one to see more."
            : view === "active"
              ? "Nothing is wrong right now. A problem opens when something fails, for example a health check."
              : "No problems match this view."
        }
        emptyActions={
          view === "active" && !filtered && MONITORS_HREF ? (
            <Button variant="secondary" asChild>
              <Link to={MONITORS_HREF}>Go to monitors</Link>
            </Button>
          ) : undefined
        }
      />
    </PageLayout>
  );
}
