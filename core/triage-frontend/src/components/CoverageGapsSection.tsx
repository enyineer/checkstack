import React from "react";
import { Link } from "react-router";
import { useGlobalScopeOptional, usePluginClient } from "@checkstack/frontend-api";
import type { HomeSectionContext } from "@checkstack/frontend-api";
import { TriageApi, type CoverageGap } from "@checkstack/triage-common";
import { Button, CollapsedSectionRow } from "@checkstack/ui";
import { useHomeScope } from "../hooks/useHomeScope";
import { coverageGapsSummary } from "../logic/coverage-gaps.logic";

const TITLE = "Coverage gaps";

const GapLink: React.FC<{ gap: CoverageGap }> = ({ gap }) => (
  <Link
    to={gap.href}
    className="rounded-sm text-link underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  >
    {gap.count.toLocaleString("en-US")} {gap.label}
  </Link>
);

/**
 * Home's "Coverage gaps" (H, lower band): how many systems of the scope lack
 * an owner, health checks or an alert route, each a link to fix them.
 * Nothing renders at zero gaps, while loading or for a caller who may not read
 * it; a failed read says so with a Retry; a partial answer says it may be
 * missing a gap.
 */
export const CoverageGapsSection: React.FC<HomeSectionContext> = ({
  collapsed,
  expand,
}) => {
  const client = usePluginClient(TriageApi);
  const { requested, isLoading: scopeLoading } = useHomeScope();
  const environmentId = useGlobalScopeOptional()?.environmentId;
  const read = client.getCoverageGaps.useGatedQuery(
    { scope: requested, environmentId },
    { enabled: !scopeLoading, staleTime: 60_000 },
  );
  if (read.state === "error") {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Couldn&apos;t load {TITLE} ·{" "}
        <Button
          variant="link"
          size="sm"
          className="h-auto px-0"
          onClick={() => void read.refetch()}
        >
          Retry
        </Button>
      </p>
    );
  }
  if (read.state !== "ready") return null;
  const { items, partial } = read.data;
  if (items.length === 0 && !partial) return null;
  if (collapsed) {
    return (
      <CollapsedSectionRow
        title={TITLE}
        summary={coverageGapsSummary({ items, partial })}
        onExpand={expand}
      />
    );
  }
  return (
    <section
      aria-label={TITLE}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-border bg-card px-3.5 py-2 text-sm"
    >
      <h2 className="font-semibold">{TITLE}:</h2>
      <ul className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {items.map((gap, index) => (
          <li key={gap.id} className="flex items-center gap-2">
            {index > 0 && (
              <span aria-hidden className="text-muted-foreground">
                ·
              </span>
            )}
            <GapLink gap={gap} />
          </li>
        ))}
      </ul>
      {partial && (
        <span className="text-muted-foreground">
          · Some gaps could not be counted
        </span>
      )}
    </section>
  );
};
