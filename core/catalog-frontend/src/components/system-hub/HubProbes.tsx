import React, { memo, useEffect } from "react";
import type { Gate } from "@checkstack/common";
import type {
  System,
  SystemActionState,
  SystemSituation,
  SystemTabState,
  SystemTabStateInput,
} from "@checkstack/catalog-common";
import { useHubReadAccess } from "./hubReadGate";

/**
 * Headless probes. A tab's (or section's, or action's) state hook lives in
 * static slot metadata; calling it from a loop would break the rules of
 * hooks, so every hook runs inside its OWN probe component that renders
 * nothing and reports the result upward. Probes are memoized and take stable
 * inputs, so a page re-render does not re-run them (performance.md).
 */

export type ReportState = (key: string, state: SystemTabState) => void;

const StateProbe = memo(function StateProbe({
  reportKey,
  useState: useProbeState,
  input,
  onReport,
}: {
  reportKey: string;
  useState: (input: SystemTabStateInput) => SystemTabState;
  input: SystemTabStateInput;
  onReport: ReportState;
}) {
  const { visible, count, problemCount, loading, denied, partial } = useProbeState(input);
  useEffect(() => {
    onReport(reportKey, { visible, count, problemCount, loading, denied, partial });
  }, [onReport, reportKey, visible, count, problemCount, loading, denied, partial]);
  return null;
});

/**
 * A probe behind a coarse, team-aware read gate: without it the tab or section
 * is hidden.
 */
const AccessGatedProbe: React.FC<{
  gate: Gate;
  reportKey: string;
  useState: (input: SystemTabStateInput) => SystemTabState;
  input: SystemTabStateInput;
  onReport: ReportState;
}> = ({ gate, ...probe }) => {
  const { allowed, loading } = useHubReadAccess({ gate, systemId: probe.input.systemId });
  const { onReport, reportKey } = probe;
  useEffect(() => {
    if (!loading && !allowed) {
      onReport(reportKey, { visible: false, loading: false, denied: true });
    }
  }, [loading, allowed, onReport, reportKey]);
  if (loading || !allowed) return null;
  return <StateProbe {...probe} />;
};

/** Probe one tab or section state hook, optionally behind its read gate. */
export const HubStateProbe: React.FC<{
  readGate?: Gate;
  reportKey: string;
  useState: (input: SystemTabStateInput) => SystemTabState;
  input: SystemTabStateInput;
  onReport: ReportState;
}> = ({ readGate, ...probe }) =>
  readGate ? (
    <AccessGatedProbe gate={readGate} {...probe} />
  ) : (
    <StateProbe {...probe} />
  );

/** A report of an action hook: its plain state and the latest `onSelect`. */
export type ReportAction = (key: string, state: SystemActionState) => void;

/**
 * Probe one `SystemActionsSlot` hook. Reports on every change of the plain
 * fields; `onSelect` is handed over with them (the page keeps the latest in a
 * ref, so a click never runs a stale closure).
 */
export const ActionProbe = memo(function ActionProbe({
  reportKey,
  useAction,
  system,
  situation,
  onReport,
}: {
  reportKey: string;
  useAction: (input: {
    system: System;
    situation: SystemSituation | undefined;
  }) => SystemActionState;
  system: System;
  situation: SystemSituation | undefined;
  onReport: ReportAction;
}) {
  const state = useAction({ system, situation });
  const { visible, label, href, disabledReason, onSelect } = state;
  useEffect(() => {
    onReport(reportKey, { visible, label, href, disabledReason, onSelect });
  }, [onReport, reportKey, visible, label, href, disabledReason, onSelect]);
  return null;
});
