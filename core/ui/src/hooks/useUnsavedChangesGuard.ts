import { useCallback, useEffect, useRef } from "react";
import type { ConfirmActionOptions } from "../components/confirmActions.logic";
import { useConfirm } from "../components/ConfirmProvider";
import { useUnsavedChanges } from "./useUnsavedChanges";

export interface UseUnsavedChangesGuardOptions {
  /** Whether the guarded form has unsaved changes (an editor's `dirty`). */
  dirty: boolean;
  /**
   * Set while everything is saved but a last step is open, for example a code
   * that must be confirmed. Leaving then asks "Leave without {name}?", because
   * "Discard changes?" would be untrue.
   */
  unfinished?: Pick<ConfirmActionOptions, "name" | "effect">;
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
  unfinished,
}: UseUnsavedChangesGuardOptions): UnsavedChangesGuard {
  const { confirmAction, confirmDiscard: askToDiscard } = useConfirm();
  const { name, effect } = unfinished ?? {};
  const ask = useCallback(
    () =>
      name !== undefined && effect !== undefined
        ? confirmAction({ action: "leaveUnfinished", name, effect })
        : askToDiscard(),
    [confirmAction, askToDiscard, name, effect],
  );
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
