import React from "react";
import { Link } from "react-router";
import { BellRing, PhoneCall } from "lucide-react";
import {
  readyData,
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { SystemRailSectionsSlot } from "@checkstack/catalog-common";
import { oncallRoutes, type OnCallResult } from "@checkstack/oncall-common";
import {
  QueryBoundary,
  Skeleton,
  type QueryBoundaryProps,
} from "@checkstack/ui";
import { TeamDetailSectionsSlot } from "@checkstack/auth-common";
import { OncallApi } from "../api";
import { PageOnCallButton } from "./PageOnCallButton";
import { chunkContaining, summarizeOnCall } from "../onCallView.logic";

type Gated = QueryBoundaryProps<OnCallResult>["query"];

const timeFormat = (zone?: string) =>
  new Intl.DateTimeFormat(undefined, {
    ...(zone ? { timeZone: zone } : {}),
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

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
        <Link
          to={setupHref}
          className="text-link underline-offset-2 hover:underline"
        >
          Set up on-call
        </Link>
      </div>
    );
  }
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
          {timeFormat().format(summary.next.start)}
        </p>
      )}
      {summary.followUps.length > 0 && (
        <div className="space-y-0.5 pt-1" data-testid="oncall-escalation">
          <p className="font-medium">Escalation</p>
          {summary.followUps.map((line) => (
            <p key={line} className="text-muted-foreground">
              {line}
            </p>
          ))}
        </div>
      )}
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
                className="text-link underline-offset-2 hover:underline"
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
    resource="on-call"
    loading={<Skeleton className="h-12 w-full" />}
  >
    {(result) => <OnCallBody result={result} targetKind={targetKind} />}
  </QueryBoundary>
);

/**
 * "N active pages" link under the on-call card. Renders nothing while loading,
 * when the caller may not read pages, or when there is none; a failed read
 * says so rather than implying there are no pages.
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
      <p className="text-xs text-muted-foreground" role="status">
        Active pages could not be loaded
      </p>
    );
  }
  const pages = readyData(read) ?? [];
  if (pages.length === 0) return null;
  const open = pages.filter((p) => p.status === "open").length;
  return (
    <Link
      to={resolveRoute(oncallRoutes.routes.pages)}
      className="flex items-center gap-1.5 text-sm text-link underline-offset-2 hover:underline"
      data-testid="active-pages-line"
    >
      <BellRing className="h-3.5 w-3.5" aria-hidden />
      {pages.length} active {pages.length === 1 ? "page" : "pages"}
      {open > 0 ? `, ${open} waiting for acknowledgement` : ""}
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
    <div className="space-y-2">
      <OnCallBoundary query={query} targetKind="system" />
      <ActivePagesLine systemId={system.id} />
      <PageOnCallButton systemId={system.id} />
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
    <section
      className="rounded-md border border-border bg-card p-4"
      aria-labelledby="team-oncall-heading"
    >
      <h2
        id="team-oncall-heading"
        className="mb-2 flex items-center gap-2 text-base font-semibold"
      >
        <PhoneCall className="h-4 w-4" aria-hidden />
        On call
      </h2>
      <OnCallBoundary query={query} targetKind="team" />
    </section>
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
      <span className="text-xs text-muted-foreground" role="status">
        On-call could not be loaded
      </span>
    );
  }
  const result = readyData(read)?.groups[groupId];
  if (!result) {
    return <span className="text-xs text-muted-foreground">Not shown</span>;
  }
  const summary = summarizeOnCall({ result, targetKind: "group" });
  if (summary.tone === "unattached") {
    return <span className="text-sm text-muted-foreground">-</span>;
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
