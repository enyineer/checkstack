import type React from "react";
import { EmptyState } from "@checkstack/ui";
import { Layers } from "lucide-react";

/**
 * The one "No systems yet" empty state, shown by the Systems page and by its
 * Configure mode alike (UX re-check M5): the same copy and steps wherever the
 * catalog is empty. `actions` carries the create button when the caller may
 * add systems.
 */
export function NoSystemsEmptyState({
  actions,
}: {
  actions?: React.ReactNode;
}): React.ReactElement {
  return (
    <EmptyState
      icon={<Layers className="size-10" />}
      title="No systems yet"
      description="Systems are the things Checkstack keeps an eye on - services, hosts, jobs, databases. Health checks, SLOs and incidents all hang off a system."
      steps={[
        "Add your first system.",
        "Attach a health check so its status reflects reality.",
        "Group related systems by team, product area or environment.",
      ]}
      actions={actions}
    />
  );
}
