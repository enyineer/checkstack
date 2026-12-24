import React, { useMemo, useRef, useState } from "react";
import { IaNodes, countLabel, iaNodeLanding } from "@checkstack/common";
import {
  ExtensionSlot,
  HomeTopSlot,
  readyData,
  useEnvironmentDirectory,
  useGlobalScope,
  useKioskMode,
  usePluginClient,
  useReportHomeAttentionState,
  useReportHomeTopSettled,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import { useAccessRules } from "@checkstack/auth-frontend";
import {
  TRIAGE_ALL_SCOPE,
  TriageApi,
  TriageNoSystemsSlot,
  type TriageScope,
  type TriageSummaryContext,
  type TriageTone,
} from "@checkstack/triage-common";
import {
  PageLayout,
  SectionCard,
  SectionCardAction,
  SectionCardMessage,
  SegmentedControl,
  useNow,
} from "@checkstack/ui";
import { useExpandedRows } from "../hooks/useExpandedRows";
import { useHomeScope } from "../hooks/useHomeScope";
import {
  emptyScopeText,
  scopeOptions,
} from "../logic/scope.logic";
import { buildAttentionRows } from "../logic/attention-rows.logic";
import { isRed, scopeSentence } from "../logic/verdict.logic";
import {
  HomeMetaSkeleton,
  HomeQueueBodySkeleton,
  HomeScopeSkeleton,
  HomeTriageSkeleton,
} from "../components/HomeTriageSkeleton";
import { HomeVerdictBar } from "../components/HomeVerdictBar";
import { MyTasksPanel } from "../components/MyTasksPanel";
import { PlatformProblems } from "../components/PlatformProblems";
import { SignedInWall } from "../components/SignedInWall";
import { TriageQueue } from "../components/TriageQueue";

/** The Systems area (an IA constant: triage imports no catalog package). */
const SYSTEMS_HREF = iaNodeLanding(IaNodes.systems);

/** Safety refetch on top of the `TRIAGE_ISSUES_CHANGED` live updates. */
const SAFETY_REFETCH_MS = 60_000;
/** How soon Home tries again by itself while it has no answer at all. */
const NO_ANSWER_REFETCH_MS = 10_000;

const NO_ROWS = { open: [], handled: [] };

/** Why a personal scope is empty, with the way out (never an all-clear). */
const EmptyScopeRow: React.FC<{
  text: string;
  scope: TriageScope;
  onShowAll: () => void;
}> = ({ text, scope, onShowAll }) => (
  <SectionCard title="Scope" hideTitle>
    <SectionCardMessage
      action={
        scope === "all" ? (
          SYSTEMS_HREF && (
            <SectionCardAction to={SYSTEMS_HREF}>Go to Systems</SectionCardAction>
          )
        ) : (
          <SectionCardAction onClick={onShowAll}>Show all systems</SectionCardAction>
        )
      }
    >
      {text}
    </SectionCardMessage>
  </SectionCard>
);

/**
 * Home's triage section (the page title "Home", the verdict, "Needs
 * attention", "For you", platform problems), or the wall screen in kiosk mode
 * (`/?kiosk`, PLAN.md P5g). Reports whether Home is red so the shell can fold
 * the lower band.
 */
export const HomeTriagePage: React.FC = () => {
  const kiosk = useKioskMode();
  return kiosk.active ? <SignedInWall /> : <HomeTriageQueue />;
};

/**
 * The triage queue. Current problems as ONE list, incidents and systems
 * together, worst first, in the chosen scope (Starred / My teams / All) and
 * the top bar's environment. The verdict counts filter the rows; a row expands inline into
 * its issues and actions. Live via `TRIAGE_ISSUES_CHANGED`.
 */
const HomeTriageQueue: React.FC = () => {
  const { accessRules } = useAccessRules();
  const welcomeFillers = useSlotExtensions(TriageNoSystemsSlot);
  const globalScope = useGlobalScope();
  const environments = useEnvironmentDirectory();
  const { requested, isLoading: scopeLoading, setScope } = useHomeScope();
  const [showSnoozed, setShowSnoozed] = useState(false);
  const [toneFilter, setToneFilter] = useState<TriageTone | null>(null);
  const now = useNow({ intervalMs: 30_000 });

  const client = usePluginClient(TriageApi);
  // Set while there is an answer on screen: only then a failed try is worth
  // hiding behind silent retries. Without one, the first failure is said.
  const [hasAnswer, setHasAnswer] = useState(false);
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
      refetchInterval: (answer) =>
        answer === undefined ? NO_ANSWER_REFETCH_MS : SAFETY_REFETCH_MS,
      ...(!hasAnswer && { retry: false as const }),
      // Keep the previous answer on screen while a scope switch loads.
      keepPrevious: true,
    },
  );
  // Header controls (scope switch, scope line) follow the last answer; the
  // body below handles every state of the read explicitly.
  const data = readyData(issuesQuery);
  if (hasAnswer !== (data !== undefined)) setHasAnswer(data !== undefined);
  // A new try after a failure is not a first load: the bar keeps saying that
  // it could not check until an answer is in, instead of blinking to a frame.
  const failing = useRef(false);
  if (issuesQuery.state === "error") failing.current = true;
  else if (issuesQuery.state !== "loading") failing.current = false;
  const rows = useMemo(() => (data ? buildAttentionRows({ data }) : NO_ROWS), [data]);
  // Owned HERE, not by the queue: the queue is swapped for the error / loading
  // frame whenever a refetch fails or the access verdict reloads, and the
  // user's opened / closed rows must survive that (see `useExpandedRows`).
  const expansion = useExpandedRows({
    rowCount: rows.open.length + rows.handled.length,
  });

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

  // Report whether Home is red (any Down / Degraded system) to the shell.
  useReportHomeAttentionState({ red: isRed({ rows }), loaded: data !== undefined });
  // The queue's height is decided by its first answer; the shell keeps the
  // lower band back until it has one. A failed or denied read is settled too
  // (never hold the band back forever on an error).
  useReportHomeTopSettled(
    !issuesQuery.accessLoading &&
      (issuesQuery.state === "ready" ||
        issuesQuery.state === "error" ||
        issuesQuery.state === "denied"),
  );

  const environmentName = globalScope.environmentId
    ? environments.find((entry) => entry.id === globalScope.environmentId)?.name
    : undefined;
  // Until the first answer the facts line is a one-line frame, so it filling in
  // does not push the body down (it stays absent when the read FAILED).
  const meta =
    data && shownScope ? (
      // The freshness ("Live · updated 8s ago") lives once, in the top bar.
      <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span>
          {scopeSentence({
            summary: data.scopeInfo.summary,
            systemCount:
              data.healthy.count === null
                ? null
                : data.groups.length +
                  data.snoozed +
                  data.healthy.count +
                  (data.healthy.noData ?? 0),
            environmentName,
          })}
        </span>
      </span>
    ) : failing.current ? undefined : (
      <HomeMetaSkeleton />
    );

  // A read that failed says nothing about the scopes: no switch, no placeholder.
  const actions = failing.current && !(data && shownScope) ? undefined : (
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
        <HomeScopeSkeleton />
      )}
    </div>
  );

  const tableSystemIds = useMemo(
    () => new Set(data ? data.groups.map((group) => group.systemId) : undefined),
    [data],
  );

  // Same gate as `triage.getIssues`: the issues rule, or a team grant on a
  // system. A caller with neither gets no section at all (Home then shows
  // `HomeOpenProblemsSection` instead), never an access-denied panel.
  if (issuesQuery.state === "denied") return null;
  // Who may read the queue is not known yet: the page's own loading frame (the
  // header and the queue's frames), never a spinner that is then replaced.
  if (issuesQuery.accessLoading) return <HomeTriageSkeleton />;

  const emptyScope =
    data && data.groups.length === 0 && data.spanningIssues.length === 0
      ? emptyScopeText({
          scope: data.scopeInfo,
          // "No systems yet" only when every source answered: a system whose
          // problem sits in a hidden source is not counted as healthy either.
          healthyCount:
            data.scope === TRIAGE_ALL_SCOPE &&
            (data.inaccessibleSources.length > 0 || data.failedSources.length > 0)
              ? null
              : data.healthy.count === null
                ? null
                : data.healthy.count + (data.healthy.noData ?? 0),
        })
      : null;

  // Nothing to watch at all yet: how to start comes first, and there is no
  // verdict (and no zero) about systems that do not exist.
  const noSystems = emptyScope !== null && data?.scope === TRIAGE_ALL_SCOPE;

  return (
    <PageLayout
      title="Home"
      meta={noSystems ? undefined : meta}
      // One scope is no choice, and an empty instance has nothing to narrow.
      actions={noSystems || (data && options.length < 2) ? undefined : actions}
      maxWidth="5xl"
      flushBottom
    >
      {/* Home's top cards (the guest sign-in card, ...) sit right under this
          page title: the section declares `pageTitle`. */}
      <ExtensionSlot slot={HomeTopSlot} />
      {failing.current ? (
        <HomeVerdictBar
          state="error"
          onRetry={() => void issuesQuery.refetch()}
        />
      ) : issuesQuery.state === "ready" ? (
        <div className="space-y-4">
          {!noSystems && (
            <HomeVerdictBar
              state="ready"
              data={issuesQuery.data}
              rows={rows}
              activeTone={toneFilter}
              onToneChange={setToneFilter}
              systemsHref={SYSTEMS_HREF}
              slotContext={summaryContext}
              onRetry={() => void issuesQuery.refetch()}
              onShowAll={() => setScope(TRIAGE_ALL_SCOPE)}
            />
          )}
          {noSystems && welcomeFillers.length > 0 && (
            <ExtensionSlot slot={TriageNoSystemsSlot} />
          )}
          {emptyScope && (!noSystems || welcomeFillers.length === 0) && (
            <EmptyScopeRow
              text={emptyScope}
              scope={issuesQuery.data.scope}
              onShowAll={() => setScope("all")}
            />
          )}
          <TriageQueue
            data={issuesQuery.data}
            rows={rows}
            toneFilter={toneFilter}
            onClearFilter={() => setToneFilter(null)}
            grantedRules={accessRules}
            now={now}
            expansion={expansion}
          />
          <MyTasksPanel
            now={now}
            scope={shownScope}
            environmentId={globalScope.environmentId}
          />
          <PlatformProblems
            environmentId={globalScope.environmentId}
            tableSystemIds={tableSystemIds}
          />
          {(issuesQuery.data.snoozed > 0 || showSnoozed) && (
            <SectionCard title="Hidden systems" hideTitle>
              <SectionCardMessage
                action={
                  <SectionCardAction onClick={() => setShowSnoozed((value) => !value)}>
                    {showSnoozed ? "Hide them again" : "Show them"}
                  </SectionCardAction>
                }
              >
                {showSnoozed
                  ? "Showing the systems you hid for now."
                  : `You hid ${countLabel({ count: issuesQuery.data.snoozed, singular: "system" })} for now.`}
              </SectionCardMessage>
            </SectionCard>
          )}
        </div>
      ) : (
        <HomeQueueBodySkeleton />
      )}
    </PageLayout>
  );
};
