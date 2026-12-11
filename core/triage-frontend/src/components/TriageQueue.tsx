import React, { useMemo, useState } from "react";
import type {
  GetIssuesOutput,
  TriageSummaryContext,
  TriageTone,
} from "@checkstack/triage-common";
import { Button } from "@checkstack/ui";
import { systemNameMap } from "../logic/group.logic";
import { filterGroupsByTone, filterNoteText } from "../logic/home-table.logic";
import { TriageSummaryStrip } from "./TriageSummaryStrip";
import { TriageTable } from "./TriageTable";

/**
 * The problem part of Home's "Needs attention": the summary strip (whose
 * counts filter the rows), the filter note, then the table. The filter is
 * local UI state; the rows stay worst first.
 */
export const TriageQueue: React.FC<{
  data: GetIssuesOutput;
  grantedRules: readonly string[];
  now: Date;
  /** The Systems area, for the healthy count; undefined when not installed. */
  systemsHref: string | undefined;
  summaryContext: TriageSummaryContext;
}> = ({ data, grantedRules, now, systemsHref, summaryContext }) => {
  const [toneFilter, setToneFilter] = useState<TriageTone | null>(null);
  const systemNames = useMemo(
    () => systemNameMap({ groups: data.groups }),
    [data.groups],
  );
  const shownGroups = useMemo(
    () => filterGroupsByTone({ groups: data.groups, tone: toneFilter }),
    [data.groups, toneFilter],
  );
  return (
    <>
      <TriageSummaryStrip
        data={data}
        activeTone={toneFilter}
        onToneChange={setToneFilter}
        systemsHref={systemsHref}
        slotContext={summaryContext}
      />
      {toneFilter && (
        <p className="text-sm text-muted-foreground">
          {filterNoteText({
            tone: toneFilter,
            shown: shownGroups.length,
            total: data.groups.length,
          })}{" "}
          <Button
            variant="link"
            size="sm"
            className="h-auto px-0"
            onClick={() => setToneFilter(null)}
          >
            Show all
          </Button>
        </p>
      )}
      {shownGroups.length > 0 && (
        <TriageTable
          groups={shownGroups}
          groupCount={data.groups.length}
          systemNames={systemNames}
          grantedRules={grantedRules}
          now={now}
        />
      )}
    </>
  );
};
