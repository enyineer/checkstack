import { useSyncExternalStore } from "react";
import { sharedState, type CapabilityLevel } from "@checkstack/common";
import {
  gatesOf,
  stepsAtLevel,
  type TourChapterDef,
  type TourGate,
  type TourLevelDef,
  type TourStepDef,
} from "@checkstack/tips-common";

/**
 * Per-browser-tab UI state: the access verdicts of every chapter gate for the
 * signed-in person, filled by the headless probes and read by the panel, the
 * welcome card, the prompt and the help menu. It is a derivation of server
 * answers (team-aware access queries), never a source of truth, and is reset on
 * every user change.
 */
export interface GateVerdict {
  loading: boolean;
  allowed: boolean;
}

type Listener = () => void;

/** One store per tab, whichever copy of this package publishes or reads. */
const store = sharedState({
  key: "tips-frontend.tourVerdicts",
  create: (): {
    verdicts: ReadonlyMap<string, GateVerdict>;
    ownerUserId: string | undefined;
    listeners: Set<Listener>;
  } => ({ verdicts: new Map(), ownerUserId: undefined, listeners: new Set() }),
});

const emit = (): void => {
  for (const listener of store.listeners) listener();
};

export const verdictKey = ({
  chapterId,
  level,
  part,
}: {
  chapterId: string;
  level: string;
  /** Which gate of a level (`g0`, ...) or step (`s:<id>`) the verdict is for. */
  part?: string;
}): string => (part ? `${chapterId}:${level}:${part}` : `${chapterId}:${level}`);

/** The verdict keys whose "any allowed" answer is the level's verdict. */
export function levelVerdictKeys({
  chapterId,
  level,
  gate,
}: {
  chapterId: string;
  level: TourLevelDef;
  gate?: TourGate;
}): string[] {
  const gates = gatesOf({ gate: gate ?? level.gate });
  return gates.length === 1 && "~orpc" in level.gate
    ? [verdictKey({ chapterId, level: level.level })]
    : gates.map((_, index) =>
        verdictKey({ chapterId, level: level.level, part: `g${index}` }),
      );
}

/** Key of a route's own gate verdict (published by `RouteProbes`). */
export const routeVerdictKey = ({ routeId }: { routeId: string }): string =>
  `route:${routeId}`;

/** Whether the person passes the gate of a route (false while unknown). */
export function routeReachable({
  routeId,
  verdicts,
}: {
  routeId: string;
  verdicts: ReadonlyMap<string, GateVerdict>;
}): boolean {
  return verdicts.get(routeVerdictKey({ routeId }))?.allowed === true;
}

/**
 * A chapter is offered only when at least one route it covers passes its own
 * gate: a chapter whose pages all end in "Access denied" is hidden, the same
 * way the sidebar hides those pages. A chapter that covers no route (a
 * cross-cutting one) is not affected.
 */
export function chapterReachable({
  chapter,
  verdicts,
}: {
  chapter: TourChapterDef;
  verdicts: ReadonlyMap<string, GateVerdict>;
}): GateVerdict {
  if (chapter.covers.length === 0) return { loading: false, allowed: true };
  let loading = false;
  for (const route of chapter.covers) {
    const verdict = verdicts.get(routeVerdictKey({ routeId: route.id }));
    if (verdict?.allowed) return { loading: false, allowed: true };
    if (!verdict || verdict.loading) loading = true;
  }
  return { loading, allowed: false };
}

/** Key of a step's detected done state (published by `StepDoneProbes`). */
export const stepDoneKey = ({
  chapterId,
  stepId,
}: {
  chapterId: string;
  stepId: string;
}): string => `done:${chapterId}/${stepId}`;

export const stepVerdictKey = ({
  chapterId,
  level,
  stepId,
}: {
  chapterId: string;
  level: string;
  stepId: string;
}): string => verdictKey({ chapterId, level, part: `s:${stepId}` });

/**
 * The verdict of a level: allowed when any of its gates is. A level whose
 * gates are not all answered yet is still loading.
 */
export function levelVerdictOf({
  chapterId,
  level,
  verdicts,
}: {
  chapterId: string;
  level: TourLevelDef;
  verdicts: ReadonlyMap<string, GateVerdict>;
}): GateVerdict {
  let loading = false;
  for (const key of levelVerdictKeys({ chapterId, level })) {
    const verdict = verdicts.get(key);
    if (verdict?.allowed) return { loading: false, allowed: true };
    if (!verdict || verdict.loading) loading = true;
  }
  return { loading, allowed: false };
}

/**
 * The steps this person sees in a chapter at their level: the cumulative steps
 * (see `stepsAtLevel`), minus any step whose own gate they do not pass and
 * any step whose page (`route`) they cannot reach.
 */
export function visibleSteps({
  chapter,
  level,
  verdicts,
}: {
  chapter: TourChapterDef;
  level: CapabilityLevel;
  verdicts: ReadonlyMap<string, GateVerdict>;
}): TourStepDef[] {
  return stepsAtLevel({ chapter, level })
    .filter(
      ({ step, from }) =>
        (!step.gate ||
          verdicts.get(
            stepVerdictKey({ chapterId: chapter.id, level: from, stepId: step.id }),
          )?.allowed === true) &&
        // "Open it" must never lead to Access denied.
        (!step.route || routeReachable({ routeId: step.route.id, verdicts })),
    )
    .map(({ step }) => step);
}

/**
 * What the store holds once a probe reports `incoming`. A verdict that was
 * answered keeps its answer while the probe re-reads (a refetch after another
 * session or tab changed the data): the answer is replaced when the new one
 * arrives, never by "unknown". Otherwise every background refetch of a probe's
 * query would flip the whole tour to "loading", unmount the open chapter and
 * lose its active step, the ring and the opened drawer. Only a probe that has
 * not answered yet is `loading`. Pure.
 */
export function settleVerdict({
  current,
  incoming,
}: {
  current: GateVerdict | undefined;
  incoming: GateVerdict;
}): GateVerdict {
  return incoming.loading && current !== undefined && !current.loading
    ? current
    : incoming;
}

export function publishVerdict({
  key,
  verdict,
}: {
  key: string;
  verdict: GateVerdict;
}): void {
  const current = store.verdicts.get(key);
  const settled = settleVerdict({ current, incoming: verdict });
  if (
    current &&
    current.loading === settled.loading &&
    current.allowed === settled.allowed
  ) {
    return;
  }
  const next = new Map(store.verdicts);
  next.set(key, settled);
  store.verdicts = next;
  emit();
}

export function clearVerdict({ key }: { key: string }): void {
  if (!store.verdicts.has(key)) return;
  const next = new Map(store.verdicts);
  next.delete(key);
  store.verdicts = next;
  emit();
}

/** Forget everything when a different person signs in. */
export function resetVerdictsForUser({
  userId,
}: {
  userId: string | undefined;
}): void {
  if (store.ownerUserId === userId) return;
  store.ownerUserId = userId;
  store.verdicts = new Map();
  emit();
}

const subscribe = (listener: Listener): (() => void) => {
  store.listeners.add(listener);
  return () => store.listeners.delete(listener);
};

/** The current verdicts (the snapshot `useVerdicts` renders from). */
export function verdictsSnapshot(): ReadonlyMap<string, GateVerdict> {
  return store.verdicts;
}

export function useVerdicts(): ReadonlyMap<string, GateVerdict> {
  return useSyncExternalStore(
    subscribe,
    () => store.verdicts,
    () => store.verdicts,
  );
}
