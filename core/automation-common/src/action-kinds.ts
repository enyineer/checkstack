/**
 * The name of each kind of step, for the editor, the run page and the
 * explanation of a run. One table, so a step has one name everywhere.
 */
export const ACTION_KIND_LABELS = {
  action: "Action",
  choose: "Choose (if / else)",
  parallel: "Parallel",
  repeat: "Repeat",
  variables: "Variables",
  condition: "Condition",
  stop: "Stop",
  wait_for_trigger: "Wait for trigger",
  wait_until: "Wait until",
  sequence: "Sequence",
  delay: "Delay",
  set_subject: "Set this run's system",
  find_artifact: "Find a result",
  close_artifact: "Close a result",
} as const satisfies Record<string, string>;

export type ActionKind = keyof typeof ACTION_KIND_LABELS;

/** The name of a stored step kind; a kind this version does not know reads "Step". */
export function describeStepKind({ kind }: { kind: string }): string {
  const known: Readonly<Record<string, string>> = ACTION_KIND_LABELS;
  return known[kind] ?? "Step";
}
