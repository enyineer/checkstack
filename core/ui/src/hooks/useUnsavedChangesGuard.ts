import { useCallback, useEffect } from "react";
import { useConfirm, type ConfirmOptions } from "../components/ConfirmProvider";
import { useUnsavedChanges } from "./useUnsavedChanges";

export interface UseUnsavedChangesGuardOptions {
  /** Whether the guarded form has unsaved changes (an editor's `dirty`). */
  dirty: boolean;
  /** The discard prompt. Default: a warning "Discard changes?" confirm. */
  prompt?: Partial<ConfirmOptions>;
}

export interface UnsavedChangesGuard {
  /**
   * Ask before throwing edits away. Resolves `true` at once when the form is
   * clean, otherwise opens the discard confirm and resolves with the answer.
   * `if (await guard.confirmDiscard()) close()`.
   */
  confirmDiscard: () => Promise<boolean>;
}

const DEFAULT_PROMPT: ConfirmOptions = {
  title: "Discard changes?",
  description: "You have unsaved changes. Are you sure you want to discard them?",
  confirmLabel: "Discard",
  cancelLabel: "Keep editing",
  variant: "warning",
};

/**
 * `useUnsavedChangesGuard` - the one discard-changes guard for editors. It
 * installs the `beforeunload` guard while `dirty`, holds an in-app navigation
 * to another page and resolves it through the shared confirm (`proceed` on
 * yes, `reset` on no), and
 * hands the editor `confirmDiscard()` for its own Cancel / close affordance.
 * It replaces the per-page `[discardOpen]` state plus `<ConfirmationModal>`.
 */
export function useUnsavedChangesGuard({
  dirty,
  prompt,
}: UseUnsavedChangesGuardOptions): UnsavedChangesGuard {
  const confirm = useConfirm();
  const {
    isBlocked,
    confirmDiscard: proceed,
    cancelDiscard: reset,
  } = useUnsavedChanges({ isDirty: dirty, blockNavigation: true });

  const options: ConfirmOptions = { ...DEFAULT_PROMPT, ...prompt };
  const { title, description, confirmLabel, cancelLabel, variant } = options;

  const ask = useCallback(
    () => confirm({ title, description, confirmLabel, cancelLabel, variant }),
    [confirm, title, description, confirmLabel, cancelLabel, variant],
  );

  useEffect(() => {
    if (!isBlocked) return;
    void ask().then((confirmed) => (confirmed ? proceed() : reset()));
  }, [isBlocked, ask, proceed, reset]);

  const confirmDiscard = useCallback(
    async () => (dirty ? ask() : true),
    [dirty, ask],
  );

  return { confirmDiscard };
}
