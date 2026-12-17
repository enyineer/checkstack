import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { useAccessRules } from "@checkstack/auth-frontend";
import { TriageApi } from "@checkstack/triage-common";
import {
  useCatalogEntryActions,
  catalogManageHref,
  type SystemSignalTone,
} from "@checkstack/catalog-common";
import {
  SectionCard,
  SectionCardAction,
  SectionCardList,
  SectionCardMessage,
  SectionCardSkeleton,
  usePerformance,
} from "@checkstack/ui";
import { Activity } from "lucide-react";
import { FleetHealthHeader } from "./FleetHealthHeader";
import { ProblemSystemRows } from "./ProblemSystemCard";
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

  const title = "System health";
  const frameProps = { title, icon: <Activity />, className: "@container" } as const;

  if (issuesQuery.state === "loading" || issuesQuery.state === "idle") {
    return (
      <SectionCardSkeleton title={title} icon={<Activity />} rows={3} className="@container" />
    );
  }

  if (issuesQuery.state === "error") {
    return (
      <SectionCard {...frameProps}>
        <SectionCardMessage
          tone="error"
          action={
            <SectionCardAction onClick={() => void issuesQuery.refetch()}>
              Retry
            </SectionCardAction>
          }
        >
          Couldn&apos;t load system health
        </SectionCardMessage>
      </SectionCard>
    );
  }

  const issues = issuesQuery.data;
  const complete = isCompleteCoverage({ data: issues });
  const note = coverageNote({ data: issues });

  // "Nothing here yet" only when the server KNOWS the caller's fleet is
  // empty, every source answered and the caller sees every system.
  if (knownSystemsCount === 0 && complete && issuesQuery.scope === "all") {
    return (
      <SectionCard {...frameProps}>
        <SectionCardMessage
          action={
            showCreate ? (
              <SectionCardAction
                onClick={() => navigate(catalogManageHref({ intent: "create" }))}
              >
                Add your first system
              </SectionCardAction>
            ) : undefined
          }
        >
          Nothing to show on the dashboard yet. Add the systems you want to monitor
          and attach health checks; anything that needs attention surfaces here.
        </SectionCardMessage>
      </SectionCard>
    );
  }

  // A filtered result with nothing in it: nothing the caller can see, never
  // a claim about the whole fleet.
  if (knownSystemsCount === 0 && issuesQuery.scope === "visible") {
    return (
      <SectionCard {...frameProps}>
        <SectionCardMessage>
          No systems you can see. Your teams have no systems with health data yet;
          systems shared with your teams show up here.
        </SectionCardMessage>
      </SectionCard>
    );
  }

  return (
    <SectionCard {...frameProps}>
      {problems.length > 0 && note && <SectionCardMessage>{note}</SectionCardMessage>}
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
        />
      ) : activeTone && visibleProblems.length === 0 ? (
        <SectionCardMessage
          action={
            <SectionCardAction onClick={() => setActiveTone(null)}>
              Show all
            </SectionCardAction>
          }
        >
          {filterEmptyTitle(activeTone)}. Nothing matches this filter right now.
        </SectionCardMessage>
      ) : (
        <SectionCardList>
          {visibleProblems.map((problem) => (
            <ProblemSystemRows
              key={problem.systemId}
              problem={problem}
              grantedRules={accessRules}
            />
          ))}
        </SectionCardList>
      )}
    </SectionCard>
  );
};
