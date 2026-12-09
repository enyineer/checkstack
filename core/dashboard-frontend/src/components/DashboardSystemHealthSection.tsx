import React, { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { usePluginClient, useApi, accessApiRef } from "@checkstack/frontend-api";
import { useAccessRules } from "@checkstack/auth-frontend";
import { TriageApi, triageAccess } from "@checkstack/triage-common";
import {
  useCatalogEntryActions,
  catalogManageHref,
} from "@checkstack/catalog-frontend";
import {
  catalogAccess,
  catalogRoutes,
  type SystemSignalTone,
} from "@checkstack/catalog-common";
import { resolveRoute } from "@checkstack/common";
import {
  SectionHeader,
  EmptyState,
  ErrorState,
  Button,
  Skeleton,
  cn,
  usePerformance,
} from "@checkstack/ui";
import {
  LayoutGrid,
  Server,
  Activity,
  ArrowRight,
  Pencil,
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
import { sectionAccess } from "../logic/sectionAccess";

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
  const accessApi = useApi(accessApiRef);
  const { accessRules } = useAccessRules();
  // Team-aware: a team that manages (or may create) systems sees the catalog
  // edit entry points too, not only holders of the global manage rule.
  const { showManage, showCreate } = useCatalogEntryActions();
  const { allowed: canViewCatalog } = accessApi.useAccess(
    catalogAccess.system.read,
  );
  const { allowed: canViewIssues, loading: issuesAccessLoading } =
    accessApi.useAccess(triageAccess.issues);

  const [activeTone, setActiveTone] = useState<SystemSignalTone | null>(null);

  const issuesQuery = triageClient.getIssues.useQuery(
    { scope: "all" },
    { staleTime: 30_000, enabled: canViewIssues },
  );
  const { data, isLoading, isError } = issuesQuery;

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

  const systemsCount =
    fleetSize({
      problems: problems.length,
      healthyCount: data?.healthy.count ?? null,
    }) ?? problems.length;
  const healthyCount = Math.max(systemsCount - problems.length, 0);
  const catalogHref = resolveRoute(catalogRoutes.routes.home);

  const access = sectionAccess({
    allowed: canViewIssues,
    loading: issuesAccessLoading,
  });
  // A visitor who may not see triage issues (e.g. an anonymous visitor) gets
  // no section at all rather than a "System health" header over nothing.
  if (access === "hidden") return null;

  const renderOverview = () => {
    if (access === "checking" || isLoading) {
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

    if (isError) {
      return (
        <ErrorState
          title="Couldn't load system health"
          description="The system health overview is temporarily unavailable. Retry in a moment."
          onRetry={() => issuesQuery.refetch()}
        />
      );
    }

    if (systemsCount === 0) {
      return (
        <EmptyState
          icon={<Server className="w-12 h-12" />}
          title="Nothing to show on the dashboard yet"
          description="Add the systems you want to monitor and attach health checks. Anything that needs attention will surface here automatically."
          steps={[
            "Open the Catalog and add the systems you want to monitor.",
            "Group related systems together (e.g. one group per team).",
            "Attach health checks so the dashboard surfaces issues the moment they appear.",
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

    return (
      <div className="space-y-[var(--d-gap)]">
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
            systemsCount={systemsCount}
            isLowPower={isLowPower}
          />
        ) : activeTone && visibleProblems.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="h-12 w-12 text-status-ok" />}
            title={filterEmptyTitle(activeTone)}
            description="Nothing matches this filter right now. Clear it to see everything that needs attention."
            actions={
              <Button variant="outline" onClick={() => setActiveTone(null)}>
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
        actions={
          systemsCount > 0 && (canViewCatalog || showManage) ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {canViewCatalog && (
                <Link
                  to={catalogHref}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline",
                    !isLowPower && "transition-colors",
                  )}
                >
                  View catalog
                  <ArrowRight className="h-4 w-4" />
                </Link>
              )}
              {showManage && (
                <Button asChild size="sm" variant="outline">
                  <Link to={catalogManageHref()}>
                    <Pencil className="h-4 w-4 mr-2" />
                    Manage catalog
                  </Link>
                </Button>
              )}
            </div>
          ) : undefined
        }
      />
      {renderOverview()}
    </section>
  );
};
