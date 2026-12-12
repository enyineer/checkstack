import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { useAccessRules } from "@checkstack/auth-frontend";
import { TriageApi } from "@checkstack/triage-common";
import {
  useCatalogEntryActions,
  catalogManageHref,
} from "@checkstack/catalog-frontend";
import { type SystemSignalTone } from "@checkstack/catalog-common";
import {
  SectionHeader,
  EmptyState,
  ErrorState,
  Button,
  Skeleton,
  usePerformance,
} from "@checkstack/ui";
import {
  LayoutGrid,
  Server,
  Activity,
  ShieldCheck,
} from "lucide-react";
import { FleetHealthHeader } from "./FleetHealthHeader";
import { ProblemSystemCard } from "./ProblemSystemCard";
import { DashboardAllClear } from "./DashboardAllClear";
import {
  countByTone,
  fleetSize,
  problemsFromGroups,
} from "../logic/triageProblems";
import { coverageNote, isCompleteCoverage } from "../logic/coverage";

/** Headline for the problem list when an active severity filter has no matches. */
const filterEmptyTitle = (tone: SystemSignalTone): string => {
  switch (tone) {
    case "error": {
      return "No critical systems";
    }
    case "warn": {
      return "No degraded systems";
    }
    case "info": {
      return "No systems on watch";
    }
    default: {
      return "No matching systems";
    }
  }
};

/**
 * Dashboard section: the fleet-health overview and problem-system list.
 *
 * Registered as a DashboardSlot extension with priority 10. One read:
 * `triage.getIssues` returns the per-system problems already aggregated,
 * access-gated and ordered by the server (the same answer as Home), so the
 * browser fans out to no plugin and re-aggregates nothing.
 */
export const DashboardSystemHealthSection: React.FC = () => {
  const { isLowPower } = usePerformance();
  const triageClient = usePluginClient(TriageApi);
  const navigate = useNavigate();
  const { accessRules } = useAccessRules();
  // Team-aware: a team that manages (or may create) systems sees the catalog
  // edit entry points too, not only holders of the global manage rule.
  const { showCreate } = useCatalogEntryActions();

  const [activeTone, setActiveTone] = useState<SystemSignalTone | null>(null);

  // Gate-fused: no call for a caller who may not see issues; the section
  // then renders nothing. A failed read shows the error, never "all clear".
  const issuesQuery = triageClient.getIssues.useGatedQuery(
    { scope: "all" },
    { staleTime: 30_000 },
  );
  // Only feeds memoized derivations; every render branch below is reached
  // through `issuesQuery.state === "ready"` first.
  const data = readyData(issuesQuery);

  const problems = useMemo(
    () => problemsFromGroups({ groups: data?.groups ?? [] }),
    [data],
  );
  const counts = useMemo(() => countByTone(problems), [problems]);

  const visibleProblems = useMemo(
    () =>
      activeTone
        ? problems.filter((p) => p.worstTone === activeTone)
        : problems,
    [problems, activeTone],
  );

  // `null`: the server cannot tell how many systems are healthy (a source
  // failed or is hidden), so no fleet size is claimed.
  const knownSystemsCount = fleetSize({
    problems: problems.length,
    healthyCount: data?.healthy.count ?? null,
  });
  const systemsCount = knownSystemsCount ?? problems.length;
  const healthyCount = Math.max(systemsCount - problems.length, 0);

  // A visitor who may not see triage issues (e.g. an anonymous visitor) gets
  // no section at all rather than a "System health" header over nothing.
  if (issuesQuery.state === "denied") return null;

  const renderOverview = () => {
    if (issuesQuery.state === "loading" || issuesQuery.state === "idle") {
      return (
        <div className="space-y-[var(--d-gap)]">
          <Skeleton variant="chart" />
          <div className="grid gap-[var(--d-gap)] @2xl:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} variant="card" />
            ))}
          </div>
        </div>
      );
    }

    if (issuesQuery.state === "error") {
      return (
        <ErrorState
          title="Couldn't load system health"
          description="The system health overview is temporarily unavailable. Retry in a moment."
          onRetry={() => void issuesQuery.refetch()}
        />
      );
    }

    const issues = issuesQuery.data;
    const complete = isCompleteCoverage({ data: issues });
    const note = coverageNote({ data: issues });

    // "Nothing here yet" only when the server KNOWS the caller's fleet is
    // empty, every source answered and the caller sees every system.
    if (knownSystemsCount === 0 && complete && issuesQuery.scope === "all") {
      return (
        <EmptyState
          icon={<Server className="w-12 h-12" />}
          title="Nothing to show on the dashboard yet"
          description="Add the systems you want to monitor and attach health checks. Anything that needs attention will surface here automatically."
          steps={[
            "Open the Catalog and add the systems you want to monitor.",
            "Group related systems together (e.g. one group per team).",
            "Attach health checks so the dashboard surfaces problems the moment they appear.",
          ]}
          actions={
            showCreate ? (
              <Button
                onClick={() => navigate(catalogManageHref({ intent: "create" }))}
              >
                <LayoutGrid className="w-4 h-4 mr-2" />
                Add your first system
              </Button>
            ) : undefined
          }
        />
      );
    }

    // A filtered result with nothing in it: nothing the caller can see, never
    // a claim about the whole fleet.
    if (knownSystemsCount === 0 && issuesQuery.scope === "visible") {
      return (
        <EmptyState
          icon={<Server className="w-12 h-12" />}
          title="No systems you can see"
          description="Your teams have no systems with health data yet. Systems shared with your teams show up here."
        />
      );
    }

    return (
      <div className="space-y-[var(--d-gap)]">
        {problems.length > 0 && note && (
          <p className="text-sm text-muted-foreground">{note}</p>
        )}
        <FleetHealthHeader
          systemsCount={systemsCount}
          problemsCount={problems.length}
          counts={counts}
          healthyCount={healthyCount}
          activeTone={activeTone}
          onToneSelect={setActiveTone}
          isLowPower={isLowPower}
        />
        {problems.length === 0 ? (
          <DashboardAllClear
            systemsCount={knownSystemsCount}
            complete={complete}
            scope={issuesQuery.scope}
            coverageNote={note}
            isLowPower={isLowPower}
          />
        ) : activeTone && visibleProblems.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="h-12 w-12 text-status-ok" />}
            title={filterEmptyTitle(activeTone)}
            description="Nothing matches this filter right now. Clear it to see everything that needs attention."
            actions={
              <Button variant="secondary" onClick={() => setActiveTone(null)}>
                Show all
              </Button>
            }
          />
        ) : (
          <div className="grid gap-[var(--d-gap)] @2xl:grid-cols-2">
            {visibleProblems.map((problem) => (
              <ProblemSystemCard
                key={problem.systemId}
                problem={problem}
                grantedRules={accessRules}
                isLowPower={isLowPower}
              />
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="@container">
      <SectionHeader
        title="System health"
        icon={<Activity className="h-5 w-5" />}
      />
      {renderOverview()}
    </section>
  );
};
