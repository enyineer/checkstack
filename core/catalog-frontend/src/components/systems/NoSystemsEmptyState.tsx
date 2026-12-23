import type React from "react";
import { EmptyState } from "@checkstack/ui";
import { emptyStateTitle, type ReadCoverage } from "@checkstack/frontend-api";
import { Layers } from "lucide-react";

/**
 * The one "No systems yet" empty state, shown by the Systems page and by its
 * Configure mode alike (UX re-check M5): the same copy and steps wherever the
 * catalog is empty. `actions` carries the create button when the caller may
 * add systems.
 */
export function NoSystemsEmptyState({
  actions,
  scope = "all",
}: {
  actions?: React.ReactNode;
  /**
   * Scope of the systems read: `visible` (filtered to the caller's team
   * grants) words it "No systems you can see", never a global all-clear.
   */
  scope?: ReadCoverage;
}): React.ReactElement {
  return (
    <EmptyState
      icon={<Layers className="size-10" />}
      title={emptyStateTitle({ resource: "systems", scope })}
      description="Systems are the things Checkstack keeps an eye on, such as services, hosts, jobs and databases. Health checks, SLOs and incidents all hang off a system."
      steps={[
        "Create your first system.",
        "Attach a health check so its status reflects reality.",
        "Group related systems by team, product area or environment.",
      ]}
      ownsCreateAction
      actions={actions}
    />
  );
}
