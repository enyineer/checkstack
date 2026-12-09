import React from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  LoadingSpinner,
} from "@checkstack/ui";
import { Layers } from "lucide-react";
import type { CoverageItem } from "../lib/team-page.logic";

export interface TeamCoverageSectionProps {
  loading: boolean;
  error: boolean;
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
  error,
  items,
}) => (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2 text-base">
        <Layers className="h-4 w-4" aria-hidden />
        Also covers
      </CardTitle>
    </CardHeader>
    <CardContent className="space-y-2">
      <p className="text-sm text-muted-foreground">
        What is attached to those systems follows the team&apos;s role on them.
        To change who can do what, change the role on the system above.
      </p>
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoadingSpinner /> Counting...
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">
          Couldn&apos;t load what this team covers.
        </p>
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
    </CardContent>
  </Card>
);
