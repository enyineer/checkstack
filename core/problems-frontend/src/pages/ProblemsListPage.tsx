import { useState } from "react";
import { useGlobalScopeOptional } from "@checkstack/frontend-api";
import type { ProblemState } from "@checkstack/problems-common";
import { PageLayout, SegmentedControl } from "@checkstack/ui";
import { ProblemsList } from "../components/ProblemsList";

type View = "active" | "closed" | "all";

const VIEW_OPTIONS: Array<{ value: View; label: string }> = [
  { value: "active", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];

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
  const [view, setView] = useState<View>("active");
  const scope = useGlobalScopeOptional();
  const environmentId = scope?.environmentId ?? undefined;
  return (
    <PageLayout
      title="Problems"
      subtitle="Things that went wrong: failing now, recovering, flapping, or closed."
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
            ? "Nothing you can see is failing right now."
            : "No problems match this view."
        }
      />
    </PageLayout>
  );
}
