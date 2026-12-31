import type { Gate } from "./gate";
import {
  userTypeNeedsAuth,
  resolveProcedureGate,
  type ProcedureWithMeta,
} from "./procedure-gate";

/**
 * The host gate of a pluggable section (a slot filler, a Home section, a
 * system tab, a dashboard widget) that declared what it reads: the section is
 * mounted only for a caller who may call EVERY procedure in `reads`.
 *
 * Each read becomes the gate the shell already evaluates for routes and nav
 * (`evaluateGate`), so a host never mounts a section whose reads the caller is
 * refused:
 *
 * - a procedure without a rule: `{ signedIn }` for a signed-in-only one, else
 *   `{ public }`;
 * - a global-only procedure: `{ procedure }` (the global rule);
 * - a team-scoped procedure: `{ procedure }` OR `{ inAnyTeam }`. The exact
 *   per-instance verdict needs the call input, which only the section knows,
 *   so a team member is let in and the section's own gate-fused read
 *   (`useGatedQuery`) decides; it renders nothing for a `denied` read. A
 *   guest or a signed-in caller with neither the rule nor a team is never
 *   mounted.
 *
 * Returns `undefined` for no reads (the host does not gate on reads).
 */
export function readsGate({
  reads,
}: {
  reads: readonly ProcedureWithMeta[];
}): Gate | undefined {
  if (reads.length === 0) return undefined;
  const gates = reads.map((procedure) => readGate({ procedure }));
  return gates.length === 1 ? gates[0] : { all: gates };
}

function readGate({ procedure }: { procedure: ProcedureWithMeta }): Gate {
  const gate = resolveProcedureGate({ procedure });
  if (gate.kind === "noRule") {
    return userTypeNeedsAuth({ userType: gate.userType })
      ? { signedIn: true }
      : { public: true };
  }
  if (gate.kind === "global") return { procedure };
  return { any: [{ procedure }, { inAnyTeam: true }] };
}
