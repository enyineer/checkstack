import { createRegisteredContext } from "@checkstack/frontend-api";
import React from "react";
import type {
  AssertableFieldDto,
  AssertionSetInputSchema,
  ResultEnvelope,
} from "@checkstack/common";
import type { z } from "zod";

/**
 * What the health check editor offers a plugin-contributed field editor that
 * lives INSIDE one check item's config form (the HTTP flow's step editor, a
 * browser check's step editor). Owned by the health check COMMON package, not
 * the frontend, so a peer domain plugin can use it without depending on
 * `@checkstack/healthcheck-frontend` (see `.claude/rules/dependencies.md`).
 *
 * The editor page provides the value around each item's form; a field editor
 * reads it with {@link useCollectorEditorHost}. It is absent outside the
 * health check editor (a story, another form): an editor must then work
 * without a Test button and without the shared rule editor.
 */

/** One authored rule or group, as the shared rule editor holds it. */
export type HostAssertionItem = z.infer<typeof AssertionSetInputSchema>[number];

/** Props of the shared rule editor the host injects (`RuleEditor` of the check editor). */
export interface HostRuleEditorProps {
  assertable: ReadonlyArray<AssertableFieldDto>;
  value: HostAssertionItem[];
  onChange: (next: HostAssertionItem[]) => void;
  /** false on a fresh form; true after the first Save or Test attempt. */
  showAllIssues: boolean;
  /** The last test's values for these fields, to show each rule's verdict. */
  sample?: { values: Record<string, unknown>; stale: boolean };
  readOnly?: boolean;
  /** Base of the DOM ids; unique per editor on the page. */
  idPrefix: string;
  /**
   * Rules only: hide "Add group" and the group controls, for a list that
   * stores a flat array of rules (a step's assertions).
   */
  flat?: boolean;
}

/** What shapes ONE Test now run; nothing in it is ever saved. */
export interface CollectorTestRequest {
  /** Cut a multi-step item's run after this step ("Run up to this step"). */
  upToStepId?: string;
  /** Merged over THIS item's config for the run (e.g. `{ upToStep, snapshot: true }`). */
  configPatch?: Readonly<Record<string, unknown>>;
  /** Merged over the check's strategy config for the run (e.g. `{ screenshots: "all" }`). */
  strategyConfigPatch?: Readonly<Record<string, unknown>>;
}

/** Test now, as one check item's field editor sees it. */
export interface CollectorTestState {
  /**
   * Run Test now for the whole draft, shaped by `args`. Resolves with the
   * result, or `undefined` when the run was not possible or failed (see
   * `error`).
   */
  run: (args?: CollectorTestRequest) => Promise<ResultEnvelope | undefined>;
  running: boolean;
  /** Test now is possible (a type is picked, the caller may test, the form is valid). */
  canRun: boolean;
  /** Why it is not possible. */
  disabledReason?: string;
  /** The last test failed as a request (not as a verdict). */
  error?: string;
  /** The last test's result of the WHOLE check; `undefined` before the first test. */
  result: ResultEnvelope | undefined;
  /** This item's result values from the last test; `undefined` before the first test. */
  values?: Record<string, unknown>;
  /** The draft or the test context changed since the last test. */
  stale: boolean;
  /** When the last test finished (ms since the epoch). */
  testedAt?: number;
  /** The step the last test was cut after, if it was a "Run up to this step". */
  lastUpToStepId?: string;
}

export interface CollectorEditorHostValue {
  /** The check item (collector entry) the field belongs to. */
  entryId: string;
  test: CollectorTestState;
  /** Set when this server cannot run the item's check type (the strategy's readiness reason). */
  unavailableReason?: string;
  RuleEditor: React.ComponentType<HostRuleEditorProps>;
  /** The editor shows every validation problem now (after a Save or Test attempt). */
  showAllIssues: boolean;
}

const CollectorEditorHostContext = createRegisteredContext<CollectorEditorHostValue | undefined>(
  "healthcheck-common.CollectorEditorHostContext",
);

/** Supplies the host to every field editor below. Memoize `value`. */
export const CollectorEditorHostProvider: React.FC<{
  value: CollectorEditorHostValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <CollectorEditorHostContext.Provider value={value}>
    {children}
  </CollectorEditorHostContext.Provider>
);

/** The health check editor's host for this item, or `undefined` outside the editor. */
export function useCollectorEditorHost(): CollectorEditorHostValue | undefined {
  return React.useContext(CollectorEditorHostContext);
}
