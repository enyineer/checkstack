import React from "react";
import { formatDistanceToNow } from "date-fns";
import { isQualifiedRuleGranted } from "@checkstack/triage-common";
import {
  DynamicIcon,
  SectionCardRow,
  cn,
  statusKindStyles,
} from "@checkstack/ui";
import {
  signalStatusOf,
  type ProblemSignal,
  type ProblemSystem,
} from "../logic/triageProblems";
import {
  resolveProblemToneStyle,
  signalCountCaption,
} from "./problemToneStyles";

/**
 * One contributed signal of a system, as an inset row under the system's row.
 * The row links only when the caller can open its destination, so the user is
 * never sent to an "Access denied" page; otherwise it is plain text.
 */
const SignalRow: React.FC<{
  signal: ProblemSignal;
  grantedRules: readonly string[];
}> = ({ signal, grantedRules }) => {
  const reachable =
    signal.href !== undefined &&
    (!signal.accessRule ||
      isQualifiedRuleGranted({ granted: grantedRules, ruleId: signal.accessRule }));
  return (
    <SectionCardRow
      inset
      to={reachable ? signal.href : undefined}
      leading={
        <DynamicIcon
          name={signal.iconName}
          className={cn(
            "size-4 shrink-0",
            statusKindStyles[signalStatusOf({ signal })].text,
          )}
        />
      }
      title={<span className="font-normal">{signal.label}</span>}
      secondary={signal.detail}
    />
  );
};

/**
 * One "needs attention" system in the System health section, as rows of the
 * shared list: a system row (status glyph, name linking to the system, how
 * many signals, how long) followed by one inset row per contributed
 * {@link SystemSignal}, each deep-linking to the page the problem comes from.
 * Signals are pre-sorted worst-first by the aggregator.
 */
export const ProblemSystemRows: React.FC<{
  problem: ProblemSystem;
  /** The caller's granted qualified rule ids (gates the row links). */
  grantedRules: readonly string[];
}> = ({ problem, grantedRules }) => {
  const tone = resolveProblemToneStyle(problem.worstTone);
  const signalCount = problem.signals.length;
  return (
    <>
      <SectionCardRow
        to={problem.systemHref ?? undefined}
        status={tone.status}
        title={problem.systemName}
        secondary={`${tone.label} · ${signalCount} ${signalCountCaption(signalCount)}`}
        trailing={
          problem.oldestSince
            ? formatDistanceToNow(new Date(problem.oldestSince), { addSuffix: true })
            : undefined
        }
      />
      {problem.signals.map((signal, index) => (
        <SignalRow
          key={`${signal.source}-${index}`}
          signal={signal}
          grantedRules={grantedRules}
        />
      ))}
    </>
  );
};
