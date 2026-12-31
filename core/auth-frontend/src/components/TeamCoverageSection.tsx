import React from "react";
import {
  QueryErrorState,
  Spinner,
  SettingsSection,
} from "@checkstack/ui";
import type { CoverageItem } from "../lib/team-page.logic";

export interface TeamCoverageSectionProps {
  loading: boolean;
  /** Set when the read failed. */
  failure?: { error: unknown; retry: () => void };
  items: readonly CoverageItem[];
}

/**
 * "Also covers": what the team inherits through its systems, as counts per kind
 * (incidents, checks, SLOs, streams, dashboards, status pages, dependencies).
 * Read-only on purpose: these follow the team's role on the system, so they are
 * changed on the system, not here.
 */
export const TeamCoverageSection: React.FC<TeamCoverageSectionProps> = ({
  loading,
  failure,
  items,
}) => (
  <SettingsSection id="also-covers" title="Also covers">
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        What is attached to those systems follows the team&apos;s role on them.
        To change who can do what, change the role on the system above.
      </p>
      {loading ? (
        <Spinner label="Counting..." />
      ) : failure ? (
        <QueryErrorState compact error={failure.error} resource="what this team covers" onRetry={failure.retry} />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing is attached to this team&apos;s systems yet.
        </p>
      ) : (
        <ul
          className="flex flex-wrap gap-2"
          aria-label="Things attached to the team's systems"
        >
          {items.map((item) => (
            <li
              key={item.resourceType}
              className="rounded border border-border bg-surface-inset px-2 py-1 text-sm tabular-nums text-foreground"
            >
              {item.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  </SettingsSection>
);
