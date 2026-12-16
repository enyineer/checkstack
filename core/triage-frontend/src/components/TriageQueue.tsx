import React, { useMemo, useState } from "react";
import { Link } from "react-router";
import { Keyboard } from "lucide-react";
import { useEnvironmentDirectory } from "@checkstack/frontend-api";
import type { GetIssuesOutput, TriageTone } from "@checkstack/triage-common";
import { Button } from "@checkstack/ui";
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
    <section aria-labelledby="home-needs-attention" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="home-needs-attention" className="text-base font-semibold">
          Needs attention
        </h2>
        {shownGroups.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="hidden text-muted-foreground md:inline-flex"
            onClick={() => setHelpOpen(true)}
            aria-label="Keyboard shortcuts"
          >
            <Keyboard aria-hidden className="size-3.5" />
            <span className="text-xs">j/k · Enter · a ack · s snooze · ?</span>
          </Button>
        )}
      </div>
      {toneFilter && (
        <p className="text-sm text-muted-foreground">
          {filterNoteText({
            tone: toneFilter,
            shown: shownGroups.length,
            total: data.groups.length,
          })}{" "}
          <Button variant="link" size="sm" className="h-auto px-0" onClick={onClearFilter}>
            Show all
          </Button>
        </p>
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
        <p className="text-sm text-muted-foreground">
          {earlySignalsText({ systemCount: early.systemCount })} ·{" "}
          <Link
            to={early.href}
            className="text-link underline-offset-2 hover:underline"
          >
            Review
          </Link>
        </p>
      )}
      {outside && (
        <p className="text-sm text-muted-foreground">
          {outside} ·{" "}
          <Button variant="link" size="sm" className="h-auto px-0" onClick={onShowAll}>
            Show
          </Button>
        </p>
      )}
      <ShortcutHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </section>
  );
};
