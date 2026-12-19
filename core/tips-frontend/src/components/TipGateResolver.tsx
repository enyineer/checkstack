import React from "react";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import type { ProcedureWithMeta } from "@checkstack/common";

/**
 * What a tip's suggestion needs from the reader. A tip that suggests an action
 * ("create", "configure", "connect", "manage") must be shown only to people who
 * can do it, using the SAME contract-derived verdict as the action itself, team
 * grants included:
 *
 *  - `{ procedure }`: the verdict of calling that procedure
 *    (`accessApi.useProcedureAccess`). Use the procedure the tip's action calls
 *    (a create procedure for "add one", an update procedure for "edit it").
 *  - `{ procedure, surface: true }`: may the person use that feature on any
 *    object (`accessApi.useUsableAccess`); for tips about a page or a concept
 *    rather than one call.
 *  - `{ open: reason }`: deliberately for everyone (for example a tip about a
 *    keyboard shortcut or reading a chart). The reason is mandatory.
 */
export type TipGate =
  | { procedure: ProcedureWithMeta; input?: unknown; surface?: false }
  | { procedure: ProcedureWithMeta; surface: true }
  | { open: string };

export interface TipVerdict {
  allowed: boolean;
  loading: boolean;
}

function CallVerdict({
  procedure,
  input,
  children,
}: {
  procedure: ProcedureWithMeta;
  input?: unknown;
  children: (verdict: TipVerdict) => React.ReactElement;
}): React.ReactElement {
  const accessApi = useApi(accessApiRef);
  const { allowed, loading } = accessApi.useProcedureAccess(procedure, input);
  return children({ allowed, loading });
}

function SurfaceVerdict({
  procedure,
  children,
}: {
  procedure: ProcedureWithMeta;
  children: (verdict: TipVerdict) => React.ReactElement;
}): React.ReactElement {
  const accessApi = useApi(accessApiRef);
  const { allowed, loading } = accessApi.useUsableAccess(procedure);
  return children({ allowed, loading });
}

/**
 * Resolve a tip's gate. Each kind is its own component so the hook count is
 * constant for a given tip (a tip's gate never changes shape).
 */
export function TipGateResolver({
  gate,
  children,
}: {
  gate: TipGate | undefined;
  children: (verdict: TipVerdict) => React.ReactElement;
}): React.ReactElement {
  if (gate === undefined || "open" in gate) {
    return children({ allowed: true, loading: false });
  }
  if (gate.surface === true) {
    return (
      <SurfaceVerdict procedure={gate.procedure}>{children}</SurfaceVerdict>
    );
  }
  return (
    <CallVerdict procedure={gate.procedure} input={gate.input}>
      {children}
    </CallVerdict>
  );
}
