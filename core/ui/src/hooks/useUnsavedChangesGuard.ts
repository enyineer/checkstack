import { useCallback, useEffect, useRef } from "react";
import { useConfirm, type ConfirmOptions } from "../components/ConfirmProvider";
import { useUnsavedChanges } from "./useUnsavedChanges";

export interface UseUnsavedChangesGuardOptions {
  /** Whether the guarded form has unsaved changes (an editor's `dirty`). */
  dirty: boolean;
  /**
   * Other words for the discard prompt. Whatever they are, staying is the main
   * button with the focus and leaving is outlined in red.
   */
  prompt?: Partial<ConfirmOptions>;
}

export interface UnsavedChangesGuard {
  /**
   * Ask before throwing edits away. Resolves `true` at once when the form is
   * clean, otherwise opens the discard confirm and resolves with the answer.
   * `if (await guard.confirmDiscard()) close()`.
   */
  confirmDiscard: () => Promise<boolean>;
  /**
   * Call in a save/create mutation's `onSuccess`, BEFORE closing the form or
   * navigating to what was saved: the edits are no longer unsaved, so neither
   * the navigation nor a close asks "Discard changes?" (UX re-check N2: after
   * "Report incident" succeeded the prompt appeared and "Keep editing" left a
   * stale form for an incident that already existed).
   */
  markSaved: () => void;
}

const DEFAULT_PROMPT: ConfirmOptions = {
  title: "Discard changes?",
  description: "Your changes are not saved.",
  confirmLabel: "Discard changes",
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
    markSaved: markEditsSaved,
  } = useUnsavedChanges({ isDirty: dirty, blockNavigation: true });
  // Mirrors `useUnsavedChanges`' saved flag for `confirmDiscard` (a close
  // right after a save must not ask either).
  const savedRef = useRef(false);
  useEffect(() => {
    if (!dirty) savedRef.current = false;
  }, [dirty]);

  const options: ConfirmOptions = { ...DEFAULT_PROMPT, ...prompt };
  const { title, description, confirmLabel, cancelLabel, variant } = options;

  const ask = useCallback(
    () =>
      confirm({
        title,
        description,
        confirmLabel,
        cancelLabel,
        variant,
        mainAction: "cancel",
      }),
    [confirm, title, description, confirmLabel, cancelLabel, variant],
  );

  useEffect(() => {
    if (!isBlocked) return;
    void ask().then((confirmed) => (confirmed ? proceed() : reset()));
  }, [isBlocked, ask, proceed, reset]);

  const confirmDiscard = useCallback(
    async () => (dirty && !savedRef.current ? ask() : true),
    [dirty, ask],
  );

  const markSaved = useCallback(() => {
    savedRef.current = true;
    markEditsSaved();
  }, [markEditsSaved]);

  return { confirmDiscard, markSaved };
}
