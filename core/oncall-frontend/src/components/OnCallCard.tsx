import React from "react";
import { Link } from "react-router";
import { BellRing } from "lucide-react";
import {
  readyData,
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import { countLabel, resolveRoute } from "@checkstack/common";
import { SystemRailSectionsSlot } from "@checkstack/catalog-common";
import {
  alertFilterSentence,
  oncallRoutes,
  type OnCallResult,
} from "@checkstack/oncall-common";
import {
  QueryErrorState,
  QueryBoundary,
  Skeleton,
  type QueryBoundaryProps,
  formatWeekdayDateTime,
  SectionCard,
  linkClass, standaloneLinkClass,
  cn,
  NoValue,
} from "@checkstack/ui";
import { TeamDetailSectionsSlot } from "@checkstack/auth-common";
import { OncallApi } from "../api";
import { PageOnCallButton } from "./PageOnCallButton";
import { chunkContaining, summarizeOnCall } from "../onCallView.logic";

type Gated = QueryBoundaryProps<OnCallResult>["query"];

/** The body of an on-call card: who now, who next, where it comes from. */
const OnCallBody: React.FC<{
  result: OnCallResult;
  targetKind: "system" | "group" | "team";
}> = ({ result, targetKind }) => {
  const summary = summarizeOnCall({ result, targetKind });
  if (result.unknownReason) {
    // Not "nobody is on call": the answer could not be worked out.
    return (
      <p
        className="text-sm text-warning"
        data-testid="oncall-card"
        role="status"
      >
        Who is on call is unknown: {result.unknownReason}
      </p>
    );
  }
  const setupHref = resolveRoute(oncallRoutes.routes.schedules);
  if (summary.tone === "unattached") {
    return (
      <div className="space-y-1 text-sm" data-testid="oncall-card">
        <p className="text-muted-foreground">{summary.headline}.</p>
        <Link to={setupHref} className={standaloneLinkClass}>
          Set up on-call
        </Link>
      </div>
    );
  }
  const scope = result.policy
    ? alertFilterSentence({ filter: result.policy })
    : null;
  return (
    <div className="space-y-1.5 text-sm" data-testid="oncall-card">
      <p>
        <span className="text-muted-foreground">On call now: </span>
        <span
          className={summary.tone === "gap" ? "text-warning" : "font-medium"}
        >
          {summary.headline}
        </span>
      </p>
      {summary.next && (
        <p className="text-muted-foreground">
          Next: {summary.next.names} from{" "}
          {formatWeekdayDateTime({ value: summary.next.start })}
        </p>
      )}
      {summary.followUps.length > 0 && (
        <div className="space-y-0.5 pt-1" data-testid="oncall-escalation">
          <p className="font-medium">
            {summary.namesFirstStep ? "Who is alerted" : "If nobody answers"}
          </p>
          {summary.followUps.map((line) => (
            <p key={line} className="text-muted-foreground">
              {line}
            </p>
          ))}
        </div>
      )}
      {scope && <p className="text-muted-foreground">{scope}</p>}
      {(summary.inheritedFrom || result.schedule) && (
        <p className="text-muted-foreground">
          {summary.inheritedFrom ? `${summary.inheritedFrom}. ` : ""}
          {result.schedule && (
            <>
              Schedule:{" "}
              <Link
                to={resolveRoute(oncallRoutes.routes.scheduleEdit, {
                  scheduleId: result.schedule.id,
                })}
                className={linkClass}
              >
                {result.schedule.name}
              </Link>
            </>
          )}
        </p>
      )}
    </div>
  );
};

/**
 * Renders a gated on-call read: skeleton while loading, an error with retry
 * when the read failed (never "nobody is on call" for a failed read), nothing
 * at all when the caller may not read it.
 */
const OnCallBoundary: React.FC<{
  query: Gated;
  targetKind: "system" | "group" | "team";
}> = ({ query, targetKind }) => (
  <QueryBoundary
    query={query}
    resource="who is on call"
    loading={<Skeleton className="h-12 w-full" />}
  >
    {(result) => <OnCallBody result={result} targetKind={targetKind} />}
  </QueryBoundary>
);

/**
 * "N open on-call alerts" link under the on-call card; a single one leads
 * straight to it. Renders nothing while loading, when the caller may not read
 * them, or when there is none; a failed read says so rather than implying
 * that nothing is alerting.
 */
const ActivePagesLine: React.FC<{ systemId: string }> = ({ systemId }) => {
  const client = usePluginClient(OncallApi);
  const read = client.listPages.useGatedQuery({
    filter: "active",
    systemId,
    limit: 20,
  });
  if (read.state === "error") {
    return (
      <QueryErrorState compact className="text-xs" error={read.error} resource="the on-call alerts" onRetry={() => void read.refetch()} />
    );
  }
  const pages = readyData(read) ?? [];
  if (pages.length === 0) return null;
  const unanswered = pages.filter((p) => p.status === "open").length;
  const only = pages.length === 1 ? pages[0] : undefined;
  return (
    <Link
      to={
        only
          ? resolveRoute(oncallRoutes.routes.pageDetail, { pageId: only.id })
          : resolveRoute(oncallRoutes.routes.pages)
      }
      className={cn(standaloneLinkClass, "flex items-center gap-1.5 text-sm")}
      data-testid="active-pages-line"
    >
      <BellRing className="h-3.5 w-3.5" aria-hidden />
      {countLabel({ count: pages.length, singular: "open on-call alert" })}
      {unanswered === 0
        ? ", being handled"
        : `, ${unanswered === pages.length ? "nobody answered yet" : `${unanswered} not answered yet`}`}
    </Link>
  );
};

/** Right-rail "On call" section of the system hub. */
export const SystemOnCallRailSection: React.FC<
  SlotContext<typeof SystemRailSectionsSlot>
> = ({ system }) => {
  const client = usePluginClient(OncallApi);
  const query = client.whoIsOnCallForSystem.useGatedQuery({
    systemId: system.id,
  });
  return (
    <div className="flex flex-col items-start gap-3">
      <OnCallBoundary query={query} targetKind="system" />
      <ActivePagesLine systemId={system.id} />
      <PageOnCallButton systemId={system.id} systemName={system.name} />
    </div>
  );
};

/** "On call" card on a team's page. */
export const TeamOnCallSection: React.FC<
  SlotContext<typeof TeamDetailSectionsSlot>
> = ({ teamId }) => {
  const client = usePluginClient(OncallApi);
  const query = client.whoIsOnCallForTeam.useGatedQuery({ teamId });
  if (query.state === "denied") return null;
  return (
    <SectionCard title="On call">
      <div className="p-4">
        <OnCallBoundary query={query} targetKind="team" />
      </div>
    </SectionCard>
  );
};

const MAX_GROUPS_PER_READ = 200;

/**
 * The "On call" cell of one row of the groups table. Every row asks the SAME
 * question for the whole visible table, so the request is issued once and
 * shared (the slot hands every row the same `visibleGroupIds`).
 */
export const GroupOnCallCell: React.FC<{
  groupId: string;
  visibleGroupIds: string[];
}> = ({ groupId, visibleGroupIds }) => {
  const client = usePluginClient(OncallApi);
  // The table may hold more groups than one read allows: every row asks for
  // the fixed-size chunk it is in, so rows of one chunk share one request and
  // no row is left unanswered.
  const read = client.whoIsOnCallForGroups.useGatedQuery({
    groupIds: chunkContaining({
      ids: visibleGroupIds,
      id: groupId,
      size: MAX_GROUPS_PER_READ,
    }),
  });
  if (read.state === "denied") return null;
  if (read.state === "loading") return <Skeleton className="h-4 w-24" />;
  if (read.state === "error") {
    return (
      <QueryErrorState compact className="text-xs" error={read.error} resource="who is on call" onRetry={() => void read.refetch()} />
    );
  }
  const result = readyData(read)?.groups[groupId];
  if (!result) {
    return <span className="text-xs text-muted-foreground">Not shown</span>;
  }
  const summary = summarizeOnCall({ result, targetKind: "group" });
  if (summary.tone === "unattached") {
    return <NoValue className="text-sm" />;
  }
  return (
    <span
      className="whitespace-nowrap text-sm"
      title={summary.inheritedFrom ?? undefined}
    >
      {summary.headline}
    </span>
  );
};
