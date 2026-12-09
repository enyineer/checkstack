import { useEffect } from "react";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import type { ProcedureWithMeta } from "@checkstack/common";
import { gatesOf, type TourChapterDef } from "@checkstack/tips-common";
import {
  clearVerdict,
  publishVerdict,
  stepVerdictKey,
  verdictKey,
} from "./verdict-store";

/**
 * One headless probe per gate: asks the access API whether the person can USE
 * the gate procedure on any object (global rule, team grant, creator grant,
 * system inheritance) and publishes the verdict under `key`. The hook count of
 * each probe is constant; React Query dedupes the underlying team queries
 * across all probes.
 */
function GateProbe({
  verdict,
  gate,
}: {
  verdict: string;
  gate: ProcedureWithMeta;
}): null {
  const accessApi = useApi(accessApiRef);
  const { loading, allowed } = accessApi.useUsableAccess(gate);
  useEffect(() => {
    publishVerdict({ key: verdict, verdict: { loading, allowed } });
  }, [verdict, loading, allowed]);
  useEffect(() => () => clearVerdict({ key: verdict }), [verdict]);
  return null;
}

/**
 * Mounts a probe for every gate of every level of every chapter, plus one per
 * step that carries its own gate (steps plugins contributed to a chapter they
 * do not own).
 */
export function LevelProbes({
  chapters,
}: {
  chapters: readonly TourChapterDef[];
}): React.ReactElement {
  const probes: React.ReactElement[] = [];
  for (const chapter of chapters) {
    for (const level of chapter.levels) {
      const gates = gatesOf({ gate: level.gate });
      const single = gates.length === 1 && "~orpc" in level.gate;
      for (const [index, gate] of gates.entries()) {
        const key = verdictKey({
          chapterId: chapter.id,
          level: level.level,
          part: single ? undefined : `g${index}`,
        });
        probes.push(<GateProbe key={key} verdict={key} gate={gate} />);
      }
      for (const step of level.steps) {
        if (!step.gate) continue;
        const key = stepVerdictKey({
          chapterId: chapter.id,
          level: level.level,
          stepId: step.id,
        });
        probes.push(<GateProbe key={key} verdict={key} gate={step.gate} />);
      }
    }
  }
  return <>{probes}</>;
}
