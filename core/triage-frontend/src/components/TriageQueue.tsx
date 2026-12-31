import { Keyboard } from "lucide-react";
import React, { useMemo, useState } from "react";
import { useEnvironmentDirectory } from "@checkstack/frontend-api";
import type { GetIssuesOutput, TriageTone } from "@checkstack/triage-common";
import {
  Disclosure,
  SectionCard,
  SectionCardAction,
  SectionCardMessage,
} from "@checkstack/ui";
import type { ExpandedRows } from "../hooks/useExpandedRows";
import { useHomeKeyboard } from "../hooks/useHomeKeyboard";
import { filterRowsByTone, type AttentionRows } from "../logic/attention-rows.logic";
import { systemNameMap } from "../logic/group.logic";
import { filterNoteText } from "../logic/home-table.logic";
import { earlySignalsText } from "../logic/verdict.logic";
import { ShortcutHelpDialog } from "./ShortcutHelpDialog";
import { TriageTable } from "./TriageTable";

/**
 * Home's "Needs attention" (C): the ONE list of incidents and systems with
 * problems, worst first. What somebody is already handling sits in a closed
 * group at its end ("Being handled (1)"), so the list starts with what nobody
 * has. Under it, how many systems have early signals. The tone filter is owned
 * by the page (the verdict counts toggle it).
 * Keyboard: j / k, Enter, x, a, s and ? (see `useHomeKeyboard`).
 */
export const TriageQueue: React.FC<{
  data: GetIssuesOutput;
  rows: AttentionRows;
  toneFilter: TriageTone | null;
  onClearFilter: () => void;
  grantedRules: readonly string[];
  now: Date;
  /**
   * Which rows are expanded, owned by the page (`useExpandedRows`) so a
   * refetch error or access reload that swaps this queue for another frame
   * does not forget what the user opened or closed.
   */
  expansion: ExpandedRows;
}> = ({ data, rows, toneFilter, onClearFilter, grantedRules, now, expansion }) => {
  const environments = useEnvironmentDirectory();
  const environmentNames = useMemo(
    () => new Map(environments.map((environment) => [environment.id, environment.name])),
    [environments],
  );
  const systemNames = useMemo(
    () => systemNameMap({ groups: data.groups }),
    [data.groups],
  );
  const open = useMemo(
    () => filterRowsByTone({ rows: rows.open, tone: toneFilter }),
    [rows.open, toneFilter],
  );
  const handled = useMemo(
    () => filterRowsByTone({ rows: rows.handled, tone: toneFilter }),
    [rows.handled, toneFilter],
  );
  const [handledOpen, setHandledOpen] = useState(false);
  const reachable = useMemo(
    () => (handledOpen ? [...open, ...handled] : open),
    [open, handled, handledOpen],
  );
  const visibleSystemIds = useMemo(
    () => data.groups.map((group) => group.systemId).toSorted(),
    [data.groups],
  );
  const { isExpanded, toggle, expand } = expansion;
  const [helpOpen, setHelpOpen] = useState(false);
  const { activeId, setActiveId } = useHomeKeyboard({
    rows: reachable,
    grantedRules,
    expand,
    toggle,
    onHelp: () => setHelpOpen(true),
  });

  const early = data.earlySignals ?? null;
  const total = rows.open.length + rows.handled.length;
  if (total === 0 && !early) return null;

  const table = {
    systemNames,
    environmentNames,
    grantedRules,
    now,
    scopeLabel: data.scopeInfo.label,
    visibleSystemIds,
    activeId,
    onActivate: setActiveId,
    isExpanded,
    onToggle: toggle,
  };
  return (
    <SectionCard
      title="Needs attention"
      action={
        reachable.length > 0 && (
          <SectionCardAction
            className="max-md:hidden"
            onClick={() => setHelpOpen(true)}
            aria-label="Keyboard shortcuts"
          >
            <Keyboard aria-hidden className="mr-1 inline size-3.5" />
            Shortcuts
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
            shown: open.length + handled.length,
            total,
          })}
        </SectionCardMessage>
      )}
      {open.length > 0 && (
        <TriageTable {...table} rows={open} ariaLabel="Needs attention" />
      )}
      {open.length === 0 && handled.length > 0 && !toneFilter && (
        <SectionCardMessage>Everything here is already being handled.</SectionCardMessage>
      )}
      {handled.length > 0 && (
        <Disclosure
          variant="row"
          label={`Being handled (${handled.length})`}
          open={handledOpen}
          onOpenChange={setHandledOpen}
        >
          <TriageTable {...table} rows={handled} ariaLabel="Being handled" />
        </Disclosure>
      )}
      {early && (
        <SectionCardMessage
          action={<SectionCardAction to={early.href}>Review</SectionCardAction>}
        >
          {earlySignalsText({ systemCount: early.systemCount })}
        </SectionCardMessage>
      )}
      <ShortcutHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </SectionCard>
  );
};
