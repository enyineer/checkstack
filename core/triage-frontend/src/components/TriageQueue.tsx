import React, { useMemo, useState } from "react";
import { useEnvironmentDirectory } from "@checkstack/frontend-api";
import type { GetIssuesOutput, TriageTone } from "@checkstack/triage-common";
import {
  SectionCard,
  SectionCardAction,
  SectionCardMessage,
} from "@checkstack/ui";
import { useHomeKeyboard } from "../hooks/useHomeKeyboard";
import { orderRows } from "../logic/attention-rows.logic";
import { systemNameMap } from "../logic/group.logic";
import { filterGroupsByTone, filterNoteText } from "../logic/home-table.logic";
import { earlySignalsText, outsideScopeHint } from "../logic/verdict.logic";
import { ShortcutHelpDialog } from "./ShortcutHelpDialog";
import { TriageTable, useExpandedRows } from "./TriageTable";

/**
 * Home's "Needs attention" (C): the table of systems with problems, worst
 * first with acknowledged ones dimmed at the end, then the muted lines under
 * it (systems with early signals, Down / Degraded systems outside the chosen
 * scope). The tone filter is owned by the page (the verdict counts toggle it).
 * Keyboard: j / k, Enter, x, a, s and ? (see `useHomeKeyboard`).
 */
export const TriageQueue: React.FC<{
  data: GetIssuesOutput;
  toneFilter: TriageTone | null;
  onClearFilter: () => void;
  grantedRules: readonly string[];
  now: Date;
  /** The label of the scope Home shows ("My teams"), for the outside-scope hint. */
  scopeLabel: string;
  /** Switch the scope to All (the outside-scope hint's "Show"). */
  onShowAll: () => void;
}> = ({ data, toneFilter, onClearFilter, grantedRules, now, scopeLabel, onShowAll }) => {
  const environments = useEnvironmentDirectory();
  const environmentNames = useMemo(
    () => new Map(environments.map((environment) => [environment.id, environment.name])),
    [environments],
  );
  const systemNames = useMemo(
    () => systemNameMap({ groups: data.groups }),
    [data.groups],
  );
  const shownGroups = useMemo(
    () =>
      orderRows({
        groups: filterGroupsByTone({ groups: data.groups, tone: toneFilter }),
      }),
    [data.groups, toneFilter],
  );
  const visibleSystemIds = useMemo(
    () => data.groups.map((group) => group.systemId).toSorted(),
    [data.groups],
  );
  const { isExpanded, toggle, expand } = useExpandedRows({
    groupCount: data.groups.length,
  });
  const [helpOpen, setHelpOpen] = useState(false);
  const { activeId, setActiveId } = useHomeKeyboard({
    groups: shownGroups,
    grantedRules,
    expand,
    toggle,
    onHelp: () => setHelpOpen(true),
  });

  const early = data.earlySignals ?? null;
  const outside = outsideScopeHint({
    outsideScope: data.outsideScope,
    scopeLabel,
  });
  if (data.groups.length === 0 && !early && !outside) return null;

  return (
    <SectionCard
      title="Needs attention"
      action={
        shownGroups.length > 0 && (
          <SectionCardAction
            className="max-md:hidden"
            onClick={() => setHelpOpen(true)}
            aria-label="Keyboard shortcuts"
          >
            j/k · Enter · a ack · s snooze · ?
          </SectionCardAction>
        )
      }
    >
      {toneFilter && (
        <SectionCardMessage
          action={
            <SectionCardAction onClick={onClearFilter}>Show all</SectionCardAction>
          }
        >
          {filterNoteText({
            tone: toneFilter,
            shown: shownGroups.length,
            total: data.groups.length,
          })}
        </SectionCardMessage>
      )}
      {shownGroups.length > 0 && (
        <TriageTable
          groups={shownGroups}
          groupCount={data.groups.length}
          systemNames={systemNames}
          environmentNames={environmentNames}
          grantedRules={grantedRules}
          now={now}
          visibleSystemIds={visibleSystemIds}
          activeId={activeId}
          onActivate={setActiveId}
          isExpanded={isExpanded}
          onToggle={toggle}
        />
      )}
      {early && (
        <SectionCardMessage
          action={<SectionCardAction to={early.href}>Review</SectionCardAction>}
        >
          {earlySignalsText({ systemCount: early.systemCount })}
        </SectionCardMessage>
      )}
      {outside && (
        <SectionCardMessage
          action={<SectionCardAction onClick={onShowAll}>Show</SectionCardAction>}
        >
          {outside}
        </SectionCardMessage>
      )}
      <ShortcutHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </SectionCard>
  );
};
