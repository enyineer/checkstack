import React from "react";
import { Link } from "react-router";
import type { StatusOrNeutral } from "@checkstack/common";
import type { TriageGroup, TriageIssue } from "@checkstack/triage-common";
import { Button, StatusGlyph, cn } from "@checkstack/ui";
import {
  KIND_LABEL,
  acknowledgementText,
  ageText,
  downstreamText,
  groupMetaText,
  isQualifiedRuleGranted,
  issueFoldText,
  primaryAction,
} from "../logic/group.logic";
import { snoozedUntilText } from "../logic/snooze.logic";
import { AcknowledgeButton, SnoozeMenu } from "./GroupActions";

/** Top rule of a group card in its worst status colour (structure, not fill). */
const TOP_BORDER_CLASSES: Readonly<Record<StatusOrNeutral, string>> = {
  up: "border-t-status-up",
  degraded: "border-t-status-degraded",
  down: "border-t-status-down",
  maintenance: "border-t-status-maintenance",
  nodata: "border-t-status-nodata",
  paused: "border-t-border-strong",
  neutral: "border-t-border-strong",
};

const IssueTitle: React.FC<{ issue: TriageIssue; canOpen: boolean }> = ({
  issue,
  canOpen,
}) => {
  if (issue.href && canOpen) {
    return (
      <Link
        to={issue.href}
        className="rounded-sm text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {issue.title}
      </Link>
    );
  }
  return <span>{issue.title}</span>;
};

const IssueRow: React.FC<{
  issue: TriageIssue;
  systemNames: ReadonlyMap<string, string>;
  grantedRules: readonly string[];
  now: Date;
}> = ({ issue, systemNames, grantedRules, now }) => {
  // A gated link target renders as plain text when the user cannot open it,
  // so nobody is sent to an "Access denied" page.
  const canOpen =
    !issue.accessRule ||
    isQualifiedRuleGranted({ granted: grantedRules, ruleId: issue.accessRule });
  const fold = issueFoldText({ issue, systemNames });
  const age = ageText({ since: issue.since, now });
  return (
    <li
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 border-t border-inset px-3.5 py-2 sm:grid-cols-[104px_minmax(0,1fr)_minmax(0,180px)_48px]",
        // Maintenance-demoted issues stay visible, but dimmed.
        issue.expectedDuringMaintenance && "text-muted-foreground",
      )}
    >
      <span className="text-sm text-muted-foreground">
        {KIND_LABEL[issue.kind]}
      </span>
      <span className="order-last col-span-2 min-w-0 sm:order-none sm:col-span-1">
        {issue.reference && (
          <span className="mr-2 font-mono text-xs text-muted-foreground">
            {issue.reference}
          </span>
        )}
        <IssueTitle issue={issue} canOpen={canOpen} />
        {issue.detail && (
          <span className="ml-2 text-sm text-muted-foreground">
            {issue.detail}
          </span>
        )}
      </span>
      <span className="hidden truncate font-mono text-xs text-muted-foreground sm:block">
        {fold}
      </span>
      <span className="text-right font-mono text-xs text-muted-foreground numeric">
        {age}
      </span>
    </li>
  );
};

/**
 * One system on Home: glyph + name + state, the group's actions, then its
 * issues (kind, title, folded count, age). Opaque card (`bg-card`) with a top
 * rule in the worst status colour.
 */
export const TriageGroupCard: React.FC<{
  group: TriageGroup;
  systemNames: ReadonlyMap<string, string>;
  grantedRules: readonly string[];
  now: Date;
}> = ({ group, systemNames, grantedRules, now }) => {
  const status: StatusOrNeutral = group.status ?? "neutral";
  const action = primaryAction({ group });
  const downstream = downstreamText({ group });
  const headingId = `triage-group-${group.systemId}`;
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "rounded-md border border-t-[3px] border-border bg-card",
        TOP_BORDER_CLASSES[status],
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {status !== "neutral" && <StatusGlyph status={status} size={10} />}
          <h2 id={headingId} className="text-lg font-semibold">
            {group.systemHref ? (
              <Link
                to={group.systemHref}
                className="rounded-sm text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {group.systemName}
              </Link>
            ) : (
              group.systemName
            )}
          </h2>
          <span className="text-sm text-muted-foreground">
            {groupMetaText({ group, now })}
          </span>
          {group.acknowledgement && (
            <span className="text-sm text-muted-foreground">
              {acknowledgementText({
                acknowledgement: group.acknowledgement,
                now,
              })}
            </span>
          )}
          {group.snoozedUntil && (
            <span className="text-sm text-muted-foreground">
              {snoozedUntilText({ until: new Date(group.snoozedUntil), now })}
            </span>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {action && (
            <Button asChild variant="secondary" size="sm">
              <Link to={action.href}>{action.label}</Link>
            </Button>
          )}
          <AcknowledgeButton
            systemId={group.systemId}
            acknowledged={group.acknowledgement !== null}
          />
          <SnoozeMenu
            systemId={group.systemId}
            systemName={group.systemName}
            snoozed={group.snoozedUntil !== null}
          />
        </div>
      </div>
      {downstream && (
        <p className="border-t border-inset px-3.5 py-1.5 text-sm text-muted-foreground">
          {downstream}
        </p>
      )}
      <ul aria-label={`Issues of ${group.systemName}`}>
        {group.issues.map((issue) => (
          <IssueRow
            key={issue.id}
            issue={issue}
            systemNames={systemNames}
            grantedRules={grantedRules}
            now={now}
          />
        ))}
      </ul>
    </section>
  );
};
