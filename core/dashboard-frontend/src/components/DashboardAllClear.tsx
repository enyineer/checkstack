import React from "react";
import type { ReadCoverage } from "@checkstack/frontend-api";
import { SectionCardMessage, StatusBadge } from "@checkstack/ui";
import { allClearWording } from "../logic/coverage";

/**
 * The System health section's resting state: ONE calm line shown when no
 * system the caller can see has a problem, in the same frame and row rhythm
 * as every other section (no hero card, no big figure: the figures are the
 * legend counts above). The up status is carried by the glyph + word badge.
 *
 * It only says "All clear" when every issue source answered and the caller
 * sees every system: a result filtered to the caller's grants, or one with
 * unchecked sources, gets the narrower "No problems found" wording.
 */
export const DashboardAllClear: React.FC<{
  /** `null` when the server cannot tell how many systems are healthy. */
  systemsCount: number | null;
  /** Every issue source answered (none inaccessible or failed). */
  complete: boolean;
  /** The scope of the issues read ("visible": filtered to the caller's grants). */
  scope: ReadCoverage;
  /** The "Not checked (...)" note, when sources could not be checked. */
  coverageNote?: string | null;
}> = ({ systemsCount, complete, scope, coverageNote }) => {
  const wording = allClearWording({ systemsCount, complete, scope });
  return (
    <>
      <SectionCardMessage className="gap-x-3">
        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusBadge status="up" label={wording.badge} size="sm" />
          <span>{wording.sentence}</span>
        </span>
      </SectionCardMessage>
      {coverageNote && <SectionCardMessage>{coverageNote}</SectionCardMessage>}
    </>
  );
};
