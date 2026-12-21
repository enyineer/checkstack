import { Link, useSearchParams } from "react-router";
import { IaNodes, iaNodeLanding } from "@checkstack/common";
import { useGlobalScopeOptional } from "@checkstack/frontend-api";
import type { ProblemState } from "@checkstack/problems-common";
import { Button, PageLayout, SegmentedControl } from "@checkstack/ui";
import { ProblemsList } from "../components/ProblemsList";

export type View = "active" | "closed" | "all";

const VIEW_OPTIONS: Array<{ value: View; label: string }> = [
  { value: "active", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];

/** The Monitors area (an IA constant: problems imports no health-check package). */
const MONITORS_HREF = iaNodeLanding(IaNodes.monitors);

/** The query parameter that keeps the Open / Closed / All switch in the URL. */
export const PROBLEMS_VIEW_PARAM = "state";

/** Parse `?state=`; anything unknown is the default "open" view. */
export function parseProblemsView(value: string | null): View {
  return value === "closed" || value === "all" ? value : "active";
}

const STATES: Record<View, ProblemState[]> = {
  active: ["open", "recovering", "flapping"],
  closed: ["closed"],
  all: ["open", "recovering", "flapping", "closed"],
};

/**
 * Every problem the caller can read. The top-bar environment narrows it to
 * that environment plus problems not tied to one.
 */
export function ProblemsListPage() {
  // The view lives in the URL (`?state=closed`) so a filtered list can be
  // shared, bookmarked and survives a reload.
  const [searchParams, setSearchParams] = useSearchParams();
  const view = parseProblemsView(searchParams.get(PROBLEMS_VIEW_PARAM));
  const setView = (next: View) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === "active") params.delete(PROBLEMS_VIEW_PARAM);
        else params.set(PROBLEMS_VIEW_PARAM, next);
        return params;
      },
      { replace: true },
    );
  const scope = useGlobalScopeOptional();
  const environmentId = scope?.environmentId ?? undefined;
  return (
    <PageLayout
      title="Problems"
      maxWidth="5xl"
      subtitle="Things that went wrong: failing now, recovering, failing on and off, or closed."
      actions={
        <SegmentedControl
          value={view}
          options={VIEW_OPTIONS}
          onValueChange={(next: View) => setView(next)}
          size="sm"
          ariaLabel="Which problems"
        />
      }
    >
      <ProblemsList
        states={STATES[view]}
        {...(environmentId ? { environmentId } : {})}
        limit={100}
        emptyTitle={view === "active" ? "No open problems" : "No problems"}
        emptyDescription={
          view === "active"
            ? "Nothing is failing right now. Problems open when something fails, for example a health check."
            : "No problems match this view."
        }
        emptyActions={
          view === "active" && MONITORS_HREF ? (
            <Button variant="secondary" asChild>
              <Link to={MONITORS_HREF}>Go to monitors</Link>
            </Button>
          ) : undefined
        }
      />
    </PageLayout>
  );
}
