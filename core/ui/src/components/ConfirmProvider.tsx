import React, {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRegisteredContext } from "../utils/registered-context";
import {
  ConfirmationModal,
  type ConfirmationModalProps,
} from "./ConfirmationModal";

/** What a {@link useConfirm} call asks the user. */
export interface ConfirmOptions {
  title: string;
  /** The explanation under the title; name what is lost for a destructive one. */
  description?: React.ReactNode;
  /** Text of the confirm button. Default "Confirm". */
  confirmLabel?: string;
  /** Text of the cancel button. Default "Cancel". */
  cancelLabel?: string;
  /** `danger` (default) styles the confirm button as destructive. */
  variant?: ConfirmationModalProps["variant"];
  /**
   * Gate the confirm button behind a typed phrase, for high-blast-radius
   * actions. See {@link ConfirmationModalProps.confirmPhrase}.
   */
  confirmPhrase?: string;
  confirmPhraseLabel?: React.ReactNode;
  confirmPhrasePlaceholder?: string;
}

/** Resolves `true` when the user confirms, `false` on cancel / Escape / overlay. */
export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

// Registered (singleton) so a runtime plugin's `useConfirm()` reaches the
// host's provider even though @checkstack/ui is bundled per consumer.
const ConfirmContext = createRegisteredContext<ConfirmFn | undefined>(
  "checkstack.ui.confirm",
);

/**
 * `useConfirm()` - the confirmation gate for destructive or surprising actions.
 *
 * ```tsx
 * const confirm = useConfirm();
 * const onDelete = async () => {
 *   if (await confirm({ title: "Delete check?", description: "This cannot be undone." })) {
 *     remove.mutate({ id });
 *   }
 * };
 * ```
 *
 * One dialog is mounted once by {@link ConfirmProvider}; there is no per-page
 * `[deleteId, setDeleteId]` state and no per-page `<ConfirmationModal>`.
 */
export const useConfirm = (): ConfirmFn => {
  const confirm = useContext(ConfirmContext);
  if (!confirm) {
    throw new Error("useConfirm must be used within a ConfirmProvider");
  }
  return confirm;
};

interface PendingConfirm {
  resolve: (confirmed: boolean) => void;
}

/** Mounts the single confirmation dialog that backs {@link useConfirm}. */
export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [options, setOptions] = useState<ConfirmOptions | undefined>();
  const [isOpen, setIsOpen] = useState(false);
  const pending = useRef<PendingConfirm | undefined>(undefined);

  const settle = useCallback((confirmed: boolean) => {
    pending.current?.resolve(confirmed);
    pending.current = undefined;
    // Keep `options` so the dialog's text does not blank during its exit.
    setIsOpen(false);
  }, []);

  const confirm = useCallback<ConfirmFn>((next) => {
    // A newer request supersedes an unanswered one (counts as cancelled).
    pending.current?.resolve(false);
    return new Promise<boolean>((resolve) => {
      pending.current = { resolve };
      setOptions(next);
      setIsOpen(true);
    });
  }, []);

  // An unmounting provider cancels whatever is still waiting on an answer.
  useEffect(
    () => () => {
      pending.current?.resolve(false);
      pending.current = undefined;
    },
    [],
  );

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {options ? (
        <ConfirmationModal
          isOpen={isOpen}
          onClose={() => settle(false)}
          onConfirm={() => settle(true)}
          title={options.title}
          message={options.description}
          confirmText={options.confirmLabel}
          cancelText={options.cancelLabel}
          variant={options.variant}
          confirmPhrase={options.confirmPhrase}
          confirmPhraseLabel={options.confirmPhraseLabel}
          confirmPhrasePlaceholder={options.confirmPhrasePlaceholder}
        />
      ) : undefined}
    </ConfirmContext.Provider>
  );
};
