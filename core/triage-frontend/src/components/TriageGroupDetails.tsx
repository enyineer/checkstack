import React, { useMemo } from "react";
import { Link } from "react-router";
import { ExtensionSlot } from "@checkstack/frontend-api";
import {
  TriageGroupActionsSlot,
  TriageGroupDetailSlot,
  type TriageGroup,
  type TriageGroupContext,
  type TriageIssue,
} from "@checkstack/triage-common";
import { cn } from "@checkstack/ui";
import {
  acknowledgementText,
  ageText,
  downstreamText,
  isQualifiedRuleGranted,
  issueFoldText,
} from "../logic/group.logic";
import { snoozedUntilText } from "../logic/snooze.logic";
import { AcknowledgeButton, SnoozeMenu } from "./GroupActions";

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
        {issue.kindLabel}
      </span>
      <span className="order-last col-span-2 min-w-0 text-sm sm:order-none sm:col-span-1">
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
 * The expanded state of one system on Home: who has it (acknowledgement,
 * snooze), its actions (Acknowledge, Snooze, then
 * {@link TriageGroupActionsSlot} fillers), "Also affects N downstream
 * systems", every issue (kind, title, folded count, age), then
 * {@link TriageGroupDetailSlot} fillers. Opaque (`bg-card`) so it reads the
 * same in the table and in a phone card.
 *
 * It never renders the row's primary action ("View system" / "View problem"):
 * the row header (`PrimaryButton` in `TriageTable`) owns it in every layout and
 * expanded state, so it appears exactly once per row. There is deliberately no
 * primary-action prop here to forget to switch off.
 */
export const TriageGroupDetails: React.FC<{
  group: TriageGroup;
  systemNames: ReadonlyMap<string, string>;
  grantedRules: readonly string[];
  now: Date;
  className?: string;
}> = ({ group, systemNames, grantedRules, now, className }) => {
  const downstream = downstreamText({ group });
  // One context object per group reference: the slot's memo bail-out keeps
  // the fillers from re-rendering while the group is unchanged.
  const slotContext = useMemo<TriageGroupContext>(() => ({ group }), [group]);
  const stateNotes = [
    group.acknowledgement
      ? acknowledgementText({ acknowledgement: group.acknowledgement, now })
      : null,
    group.snoozedUntil
      ? snoozedUntilText({ until: new Date(group.snoozedUntil), now })
      : null,
  ].filter((note): note is string => note !== null);

  return (
    <div className={cn("bg-card", className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
        {stateNotes.length > 0 && (
          <span className="text-sm text-muted-foreground">
            {stateNotes.join(" · ")}
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <AcknowledgeButton
            systemId={group.systemId}
            acknowledged={group.acknowledgement !== null}
          />
          <SnoozeMenu
            systemId={group.systemId}
            systemName={group.systemName}
            snoozed={group.snoozedUntil !== null}
          />
          <ExtensionSlot slot={TriageGroupActionsSlot} context={slotContext} />
        </div>
      </div>
      {downstream && (
        <p className="border-t border-inset px-3.5 py-1.5 text-sm text-muted-foreground">
          {downstream}
        </p>
      )}
      <ul aria-label={`Problems of ${group.systemName}`}>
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
      <ExtensionSlot slot={TriageGroupDetailSlot} context={slotContext} />
    </div>
  );
};
