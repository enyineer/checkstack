import {
  buildProblemScopeClauses,
  scopeClausesAllow,
  type ProblemGateFacts,
} from "./scope";
import type { ProblemGate } from "./kind";

/**
 * Whether a caller may change the responder of one problem, beyond holding the
 * assign-responders rule (enforced by the procedure): the caller must pass the
 * problem's kind read gate, the same decision as reading it. Trusted services
 * pass every gate. Pure, so the decision is pinned per principal kind.
 */
export function canAssignResponder({
  kinds,
  facts,
  row,
}: {
  kinds: ReadonlyArray<{ kindId: string; gate: ProblemGate }>;
  facts: ProblemGateFacts;
  row: { kindId: string; gateId: string };
}): boolean {
  const clauses = buildProblemScopeClauses({
    kinds: kinds.map((kind) => ({ kindId: kind.kindId, gate: kind.gate })),
    facts,
  });
  return scopeClausesAllow({ clauses, row });
}

/** The new responder for a write, or `unchanged` when nothing should change. */
export function nextResponder({
  current,
  requested,
  onlyIfUnset,
}: {
  current: string | null;
  requested: string | null;
  onlyIfUnset: boolean;
}): {
  change: "set" | "cleared" | "unchanged";
  responderUserId: string | null;
} {
  if (onlyIfUnset && current !== null)
    return { change: "unchanged", responderUserId: current };
  if (requested === current)
    return { change: "unchanged", responderUserId: current };
  return {
    change: requested === null ? "cleared" : "set",
    responderUserId: requested,
  };
}
