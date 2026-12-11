import { useEffect, useMemo } from "react";
import {
  accessApiRef,
  pluginRegistry,
  useApi,
} from "@checkstack/frontend-api";
import { evaluateGate, type ProcedureWithMeta } from "@checkstack/common";
import {
  chapterRoutes,
  gatesOf,
  type TourChapterDef,
} from "@checkstack/tips-common";
import {
  clearVerdict,
  publishVerdict,
  routeVerdictKey,
  stepVerdictKey,
  verdictKey,
} from "./verdict-store";

/**
 * Publishes, for every route a chapter covers or a step opens, whether the
 * person passes that route's OWN gate (the one the route guard and the sidebar
 * use). A chapter whose routes all end in "Access denied" is hidden, and a step
 * whose page is unreachable is dropped, so the tour never disagrees with the
 * sidebar. A route no plugin registered is unreachable.
 */
function RouteProbes({
  chapters,
}: {
  chapters: readonly TourChapterDef[];
}): null {
  const accessApi = useApi(accessApiRef);
  const { loading, principal } = accessApi.useGatePrincipal();
  const routeIds = useMemo(
    () =>
      [
        ...new Set(
          chapters.flatMap((chapter) =>
            chapterRoutes({ chapter }).map((route) => route.id),
          ),
        ),
      ].toSorted(),
    [chapters],
  );
  useEffect(() => {
    const gates = new Map(
      pluginRegistry.getAllRoutes().map((route) => [route.id, route.gate]),
    );
    for (const routeId of routeIds) {
      const gate = gates.get(routeId);
      const allowed = gate ? evaluateGate({ gate, principal }) : false;
      publishVerdict({
        key: routeVerdictKey({ routeId }),
        // Gates have no negation: an allowed verdict is final while loading.
        verdict: { loading: loading && !allowed, allowed },
      });
    }
  }, [routeIds, loading, principal]);
  useEffect(
    () => () => {
      for (const routeId of routeIds) {
        clearVerdict({ key: routeVerdictKey({ routeId }) });
      }
    },
    [routeIds],
  );
  return null;
}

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
  return (
    <>
      <RouteProbes chapters={chapters} />
      {probes}
    </>
  );
}
