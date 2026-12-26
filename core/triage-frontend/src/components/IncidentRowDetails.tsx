import React from "react";
import { Link } from "react-router";
import type { TriageGroup, TriageSpanningIssue } from "@checkstack/triage-common";
import { cn, focusRing, standaloneLinkClass } from "@checkstack/ui";
import { affectedText } from "../logic/attention-rows.logic";
import { issueFoldText } from "../logic/group.logic";
import { handlingText } from "../logic/home-table.logic";
import { snoozedUntilText } from "../logic/snooze.logic";
import { AcknowledgeButton, SnoozeMenu } from "./GroupActions";

/**
 * The expanded state of an incident on Home: the systems it affects. A system
 * whose only problem is this incident is listed here with its actions, because
 * it has no row of its own; the others are named (they are listed elsewhere, or
 * lie outside the scope shown). Opaque (`bg-card`) like every row detail.
 */
export const IncidentRowDetails: React.FC<{
  issue: TriageSpanningIssue;
  systems: readonly TriageGroup[];
  systemNames: ReadonlyMap<string, string>;
  now: Date;
  className?: string;
}> = ({ issue, systems, systemNames, now, className }) => {
  const nested = new Set(systems.map((group) => group.systemId));
  const others = issue.systems.filter((system) => !nested.has(system.id));
  const otherCount = issue.systemCount - systems.length;
  return (
    <div className={cn("bg-card", className)}>
      {systems.length > 0 && (
        <ul
          aria-label={`Systems affected by ${issue.title}`}
          className="divide-y divide-border/60"
        >
          {systems.map((group) => {
            const notes = [
              ...group.issues.map((entry) => issueFoldText({ issue: entry, systemNames })),
              handlingText({
                acknowledgement: group.acknowledgement,
                responder: group.responder,
                now,
              }),
              group.snoozedUntil
                ? snoozedUntilText({ until: new Date(group.snoozedUntil), now })
                : null,
            ].filter((note): note is string => !!note);
            return (
              <li
                key={group.systemId}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2"
              >
                <span className="min-w-0 flex-[1_1_12rem] text-sm [overflow-wrap:anywhere]">
                  {group.systemHref ? (
                    <Link
                      to={group.systemHref}
                      className={cn("rounded-sm font-medium", standaloneLinkClass, focusRing)}
                    >
                      {group.systemName}
                    </Link>
                  ) : (
                    <span className="font-medium">{group.systemName}</span>
                  )}
                  {notes.length > 0 && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {notes.join(" · ")}
                    </span>
                  )}
                </span>
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  <AcknowledgeButton
                    systemId={group.systemId}
                    acknowledged={group.acknowledgement !== null}
                  />
                  <SnoozeMenu
                    systemId={group.systemId}
                    systemName={group.systemName}
                    snoozed={group.snoozedUntil !== null}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {otherCount > 0 && others.length > 0 && (
        <p className="border-t border-inset px-3.5 py-2 text-sm text-muted-foreground first:border-t-0">
          {systems.length > 0 ? "Also affects " : "Affects "}
          {affectedText({ names: others.map((system) => system.name), total: otherCount })}
        </p>
      )}
    </div>
  );
};
