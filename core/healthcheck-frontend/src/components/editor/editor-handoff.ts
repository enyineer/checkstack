import type { ResultEnvelope } from "@checkstack/common";
import type { StagedSystems } from "../assignments/staged-systems.logic";
import type { EditorSectionId } from "./editor-sections.logic";
import type { SaveStepResult } from "./save-plan.logic";
import type { AssertionItemInput } from "../rules/rule-tree.logic";
import type { TestContext } from "./test-panel.logic";

/**
 * What the create page hands to the edit page of the check it just created.
 * The create and edit routes are different route elements, so switching the
 * URL to the edit route remounts the editor; this keeps the staged state (a
 * system write that failed, the last test, the open sections) across it.
 * Browser-tab memory only: it is UI state, never a source of truth.
 */
export interface EditorHandoff {
  staged: StagedSystems;
  results: SaveStepResult[];
  expanded: EditorSectionId[];
  showAllIssues: boolean;
  test?: {
    result: ResultEnvelope;
    testedAt: number;
    fingerprint: string;
    context: TestContext;
    /** The rules of each check item when the test ran (see `liveTestOutcome`). */
    testedRules: Readonly<Record<string, ReadonlyArray<AssertionItemInput>>>;
    upToStep?: { collectorEntryId: string; stepId: string };
  };
  /**
   * The Test-as context the person CHOSE, if any. Kept apart from
   * `test.context` (where the last sample ran): a sample taken before a system
   * was added ran with no system, and restoring that as the choice would flip
   * the panel to "No system" on save although the check now runs on one.
   */
  testContext?: TestContext;
}

/** The edit page's initial Test-as choice: only what the person chose, never the sample's context. */
export function initialTestContextChoice(handoff: EditorHandoff | undefined): TestContext | undefined {
  return handoff?.testContext;
}

const handoffs = new Map<string, EditorHandoff>();

export function stashEditorHandoff({ configurationId, handoff }: { configurationId: string; handoff: EditorHandoff }): void {
  handoffs.set(configurationId, handoff);
}

/** The handoff for a check, if the create page left one (read in a state initializer). */
export function peekEditorHandoff(configurationId: string | undefined): EditorHandoff | undefined {
  return configurationId ? handoffs.get(configurationId) : undefined;
}

/** Forget the handoff once the edit page took it over. */
export function clearEditorHandoff(configurationId: string | undefined): void {
  if (configurationId) handoffs.delete(configurationId);
}
