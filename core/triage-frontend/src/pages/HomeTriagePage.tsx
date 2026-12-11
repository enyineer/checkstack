import React, { useMemo, useState } from "react";
import { Link } from "react-router";
import { IaNodes, iaNodeLanding } from "@checkstack/common";
import {
  ExtensionSlot,
  HomeTopSlot,
  readyData,
  useGlobalScope,
  useKioskMode,
  usePluginClient,
} from "@checkstack/frontend-api";
import { useAccessRules } from "@checkstack/auth-frontend";
import { HomeOpenProblems } from "../components/HomeOpenProblems";
import {
  TriageApi,
  type GetIssuesOutput,
  type TriageScope,
  type TriageSummaryContext,
} from "@checkstack/triage-common";
import {
  Button,
  PageLayout,
  QueryErrorState,
  SegmentedControl,
  Skeleton,
  StatusGlyph,
  useNow,
} from "@checkstack/ui";
import { useHomeScope } from "../hooks/useHomeScope";
import { healthyText, summaryText } from "../logic/group.logic";
import {
  emptyScopeText,
  scopeOptions,
  scopeSuffix,
} from "../logic/scope.logic";
import { sourceTitles } from "../logic/source-labels.logic";
import { MyTasksPanel } from "../components/MyTasksPanel";
import { TriageQueue } from "../components/TriageQueue";
import { SignedInWall } from "../components/SignedInWall";

/** The Systems area (an IA constant: triage imports no catalog package). */
const SYSTEMS_HREF = iaNodeLanding(IaNodes.systems);

/** Safety refetch on top of the `TRIAGE_ISSUES_CHANGED` live updates. */
const SAFETY_REFETCH_MS = 60_000;

const SURFACE_ROW_CLASSES =
  "flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md border border-border bg-card px-3.5 py-2.5";

/** Sources Home could not check: never read as "clear" (honest coverage). */
const CoverageNote: React.FC<{ data: GetIssuesOutput }> = ({ data }) => {
  const parts: string[] = [];
  if (data.inaccessibleSources.length > 0) {
    parts.push(
      `not visible to you: ${sourceTitles({ sourceIds: data.inaccessibleSources, labels: data.sourceLabels })}`,
    );
  }
  if (data.failedSources.length > 0) {
    parts.push(
      `failed to load: ${sourceTitles({ sourceIds: data.failedSources, labels: data.sourceLabels })}`,
    );
  }
  if (parts.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      Not checked ({parts.join("; ")}). Problems there are not shown.
    </p>
  );
};

/** The calm empty state: no celebration, just the fact and the scope. */
const AllHealthy: React.FC<{
  data: GetIssuesOutput;
  onShowAll: () => void;
}> = ({ data, onShowAll }) => {
  const complete =
    data.inaccessibleSources.length === 0 && data.failedSources.length === 0;
  const emptyScope = emptyScopeText({
    scope: data.scope,
    // "No systems yet" only when every source answered: a system whose
    // problem sits in a hidden source is not counted as healthy either.
    healthyCount: data.scope === "all" && !complete ? null : data.healthy.count,
  });
  if (emptyScope) {
    return (
      <div className={SURFACE_ROW_CLASSES}>
        <span className="flex-1">{emptyScope}</span>
        {data.scope === "all" ? (
          SYSTEMS_HREF && (
            <Link
              to={SYSTEMS_HREF}
              className="text-sm text-link underline-offset-2 hover:underline"
            >
              Go to Systems
            </Link>
          )
        ) : (
          <Button variant="link" size="sm" onClick={onShowAll}>
            Show all systems
          </Button>
        )}
      </div>
    );
  }
  const healthy = healthyText({ count: data.healthy.count, scope: data.scope });
  return (
    <div className={SURFACE_ROW_CLASSES}>
      <StatusGlyph status="up" size={10} />
      <span className="font-semibold">
        {complete ? "All systems up" : "No problems found"}
      </span>
      <span className="text-muted-foreground">
        {healthy ??
          `Nothing needs attention${scopeSuffix({ scope: data.scope })}.`}
      </span>
    </div>
  );
};

/**
 * Home's triage section ("Needs attention"), or the wall screen in kiosk mode
 * (`/?kiosk`, PLAN.md P5g).
 */
export const HomeTriagePage: React.FC = () => {
  const kiosk = useKioskMode();
  return kiosk.active ? <SignedInWall /> : <HomeTriageQueue />;
};

/**
 * The triage queue. Current problems as ONE table, a row per system, worst
 * first, in the chosen scope (Starred / My teams / All) and the top bar's
 * environment. The summary strip's counts filter the rows; a row expands
 * inline into its issues and actions. Live via `TRIAGE_ISSUES_CHANGED`.
 */
const HomeTriageQueue: React.FC = () => {
  const { accessRules } = useAccessRules();
  const globalScope = useGlobalScope();
  const { requested, isLoading: scopeLoading, setScope } = useHomeScope();
  const [showSnoozed, setShowSnoozed] = useState(false);
  const now = useNow({ intervalMs: 30_000 });

  const client = usePluginClient(TriageApi);
  // Gated on `triage.getIssues` itself: the issues rule, or a team grant on a
  // system.
  const issuesQuery = client.getIssues.useGatedQuery(
    {
      scope: requested,
      environmentId: globalScope.environmentId,
      includeSnoozed: showSnoozed,
    },
    {
      // Wait for the saved scope: no request in a scope that may change.
      enabled: !scopeLoading,
      refetchInterval: SAFETY_REFETCH_MS,
      // Keep the previous answer on screen while a scope switch loads.
      placeholderData: (previous) => previous,
    },
  );
  // Header controls (scope switch, summary) follow the last answer; the body
  // below handles every state of the read explicitly.
  const data = readyData(issuesQuery);

  const shownScope: TriageScope | undefined = data?.scope ?? requested;
  const options = useMemo(
    () =>
      scopeOptions({
        availableScopes: data?.availableScopes,
        current: shownScope,
      }),
    [data?.availableScopes, shownScope],
  );
  const summaryContext = useMemo<TriageSummaryContext | undefined>(
    () =>
      shownScope
        ? { scope: shownScope, environmentId: globalScope.environmentId }
        : undefined,
    [shownScope, globalScope.environmentId],
  );

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {data && shownScope ? (
        <SegmentedControl
          ariaLabel="Scope"
          options={options}
          value={shownScope}
          onValueChange={setScope}
        />
      ) : (
        // Neutral until the first answer says which scopes exist (no flash
        // of every scope).
        <Skeleton className="h-8 w-44" />
      )}
    </div>
  );

  const healthy = data
    ? healthyText({ count: data.healthy.count, scope: data.scope })
    : null;

  // Same gate as `triage.getIssues`: the issues rule, or a team grant on a
  // system. A caller with neither gets no section at all (Home then shows
  // `HomeOpenProblemsSection` instead), never an access-denied panel.
  if (issuesQuery.state === "denied") return null;

  return (
    <PageLayout
      title="Needs attention"
      // With nothing to show the row below says so once; no second
      // "Nothing needs attention" in the subtitle (UX critic M2).
      subtitle={
        data && data.groups.length > 0
          ? summaryText({ groups: data.groups })
          : undefined
      }
      actions={actions}
      loading={issuesQuery.accessLoading}
      maxWidth="5xl"
    >
      {/* Home's top cards (welcome tour, queue lag, ...) sit right under
          this page title: the section declares `pageTitle`. */}
      <ExtensionSlot slot={HomeTopSlot} />
      {issuesQuery.state === "error" ? (
        <QueryErrorState
          error={issuesQuery.error}
          onRetry={() => void issuesQuery.refetch()}
          resource="open problems"
        />
      ) : issuesQuery.state === "ready" ? (
        <div className="space-y-3.5">
          <MyTasksPanel
            now={now}
            scope={shownScope}
            environmentId={globalScope.environmentId}
          />
          <CoverageNote data={issuesQuery.data} />
          {issuesQuery.data.groups.length === 0 ? (
            <AllHealthy data={issuesQuery.data} onShowAll={() => setScope("all")} />
          ) : (
            <>
              {summaryContext && (
                <TriageQueue
                  data={issuesQuery.data}
                  grantedRules={accessRules}
                  now={now}
                  systemsHref={SYSTEMS_HREF}
                  summaryContext={summaryContext}
                />
              )}
              {healthy && (
                <div className={SURFACE_ROW_CLASSES}>
                  <StatusGlyph status="up" size={10} />
                  <span className="flex-1">{healthy}</span>
                  {SYSTEMS_HREF && (
                    <Link
                      to={SYSTEMS_HREF}
                      className="text-sm text-link underline-offset-2 hover:underline"
                    >
                      Show all systems
                    </Link>
                  )}
                </div>
              )}
            </>
          )}
          <HomeOpenProblems environmentId={globalScope.environmentId} />
          {(issuesQuery.data.snoozed > 0 || showSnoozed) && (
            <p className="text-sm text-muted-foreground">
              {showSnoozed
                ? "Showing the systems you snoozed."
                : `${issuesQuery.data.snoozed} snoozed ${
                    issuesQuery.data.snoozed === 1 ? "system is" : "systems are"
                  } hidden.`}{" "}
              <Button
                variant="link"
                size="sm"
                className="h-auto px-0"
                onClick={() => setShowSnoozed((value) => !value)}
              >
                {showSnoozed ? "Hide snoozed" : "Show snoozed"}
              </Button>
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}
    </PageLayout>
  );
};
