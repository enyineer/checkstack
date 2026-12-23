import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { userFacingErrorText } from "@checkstack/common";
import { createRegisteredContext } from "../utils/registered-context";
import {
  ConfirmationModal,
  type ConfirmationModalProps,
} from "./ConfirmationModal";
import {
  actionWording,
  deleteWording,
  type ConfirmActionOptions,
  type ConfirmDeleteOptions,
  type ConfirmWording,
} from "./confirmActions.logic";

/** What a free-form {@link useConfirm} call asks the user. */
export interface ConfirmOptions {
  title: string;
  /** The explanation under the title; name what is lost for a destructive one. */
  description?: React.ReactNode;
  /** Text of the confirm button. Default "Confirm". */
  confirmLabel?: string;
  /** Text of the confirm button while `run` runs. Default: `confirmLabel`. */
  pendingLabel?: string;
  /** Text of the cancel button. Default "Cancel". */
  cancelLabel?: string;
  /** `danger` (default) styles the confirm button as destructive. */
  tone?: ConfirmationModalProps["tone"];
  /** Which button is the filled, focused one. See {@link ConfirmationModalProps.mainAction}. */
  mainAction?: ConfirmationModalProps["mainAction"];
  /**
   * Gate the confirm button behind a typed phrase, for high-blast-radius
   * actions. See {@link ConfirmationModalProps.confirmPhrase}.
   */
  confirmPhrase?: string;
  confirmPhraseLabel?: React.ReactNode;
  confirmPhrasePlaceholder?: string;
  /** See `run` of {@link ConfirmDeleteOptions}. */
  run?: () => Promise<unknown>;
}

/** What {@link ConfirmFn.confirmDiscard} may change. */
export interface ConfirmDiscardOptions {
  /** One sentence on what is lost. Default "Your changes are not saved." */
  loses?: string;
}

/**
 * The result of {@link useConfirm}. Every function resolves `true` when the
 * user confirmed (and `run`, if given, succeeded) and `false` on cancel,
 * Escape or a click outside.
 */
export interface ConfirmFn {
  /** Free-form question. Prefer the helpers, which bring the wording. */
  (options: ConfirmOptions): Promise<boolean>;
  /** "Delete Payments?" / what is lost / "Delete team". */
  confirmDelete: (options: ConfirmDeleteOptions) => Promise<boolean>;
  /** The same shape for the other actions that ask: revoke, replace, resolve, ... */
  confirmAction: (options: ConfirmActionOptions) => Promise<boolean>;
  /**
   * "Discard changes?" with "Keep editing" as the main button. An editor gets
   * it from `useUnsavedChangesGuard`; call it yourself for a "Discard" button.
   */
  confirmDiscard: (options?: ConfirmDiscardOptions) => Promise<boolean>;
}

// Registered (singleton) so a runtime plugin's `useConfirm()` reaches the
// host's provider even though @checkstack/ui is bundled per consumer.
const ConfirmContext = createRegisteredContext<ConfirmFn | undefined>(
  "checkstack.ui.confirm",
);

/**
 * `useConfirm()` - the question before something is lost or other people
 * notice. The helpers take facts and write the texts, so every question reads
 * the same: "Verb name?", one sentence, the same verb on the button.
 *
 * ```tsx
 * const { confirmDelete } = useConfirm();
 * const remove = usePluginClient(AuthApi).deleteTeam.useMutation();
 * const onDelete = (team: { id: string; name: string }) =>
 *   confirmDelete({
 *     type: "team",
 *     name: team.name,
 *     loses: "Its members lose the access it gives them.",
 *     run: () => remove.mutateAsync({ id: team.id }),
 *   });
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

/** The dialog options of a helper's wording. */
function toOptions({
  wording,
  subject,
}: {
  wording: ConfirmWording;
  subject: Pick<ConfirmActionOptions, "name" | "details" | "typeToConfirm" | "run">;
}): ConfirmOptions {
  return {
    title: wording.title,
    description: subject.details ? (
      <div className="space-y-3">
        <p>{wording.sentence}</p>
        {subject.details}
      </div>
    ) : (
      wording.sentence
    ),
    confirmLabel: wording.button,
    pendingLabel: wording.running,
    tone: wording.tone === "danger" ? "danger" : "info",
    confirmPhrase: subject.typeToConfirm ? subject.name : undefined,
    run: subject.run,
  };
}

/** Mounts the single confirmation dialog that backs {@link useConfirm}. */
export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [options, setOptions] = useState<ConfirmOptions | undefined>();
  const [isOpen, setIsOpen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const pending = useRef<PendingConfirm | undefined>(undefined);
  const running = useRef(false);

  const settle = useCallback((confirmed: boolean) => {
    pending.current?.resolve(confirmed);
    pending.current = undefined;
    // Keep `options` so the dialog's text does not blank during its exit.
    setIsOpen(false);
  }, []);

  const ask = useCallback((next: ConfirmOptions) => {
    // An action that already runs keeps the dialog; the new question is not asked.
    if (running.current) return Promise.resolve(false);
    // A newer request supersedes an unanswered one (counts as cancelled).
    pending.current?.resolve(false);
    return new Promise<boolean>((resolve) => {
      pending.current = { resolve };
      setOptions(next);
      setError(undefined);
      setIsOpen(true);
    });
  }, []);

  const api = useMemo<ConfirmFn>(
    () =>
      Object.assign((next: ConfirmOptions) => ask(next), {
        confirmDelete: (subject: ConfirmDeleteOptions) =>
          ask(toOptions({ wording: deleteWording(subject), subject })),
        confirmAction: (subject: ConfirmActionOptions) =>
          ask(toOptions({ wording: actionWording(subject), subject })),
        confirmDiscard: ({
          loses = "Your changes are not saved.",
        }: ConfirmDiscardOptions = {}) =>
          ask({
            title: "Discard changes?",
            description: loses,
            confirmLabel: "Discard changes",
            cancelLabel: "Keep editing",
            tone: "warning",
            mainAction: "cancel",
          }),
      }),
    [ask],
  );

  const onConfirm = async () => {
    const run = options?.run;
    if (!run) {
      settle(true);
      return;
    }
    if (running.current) return;
    running.current = true;
    setIsRunning(true);
    setError(undefined);
    try {
      await run();
      settle(true);
    } catch (error_) {
      // Stay open with the reason, so the reader can try again or cancel.
      setError(userFacingErrorText({ error: error_ }));
    } finally {
      running.current = false;
      setIsRunning(false);
    }
  };

  // An unmounting provider cancels whatever is still waiting on an answer.
  useEffect(
    () => () => {
      pending.current?.resolve(false);
      pending.current = undefined;
    },
    [],
  );

  return (
    <ConfirmContext.Provider value={api}>
      {children}
      {options ? (
        <ConfirmationModal
          open={isOpen}
          onOpenChange={(open) => {
            if (!open) settle(false);
          }}
          onConfirm={() => void onConfirm()}
          title={options.title}
          description={options.description}
          confirmLabel={options.confirmLabel}
          cancelLabel={options.cancelLabel}
          tone={options.tone}
          pending={isRunning}
          pendingLabel={options.pendingLabel}
          error={error}
          mainAction={options.mainAction}
          confirmPhrase={options.confirmPhrase}
          confirmPhraseLabel={options.confirmPhraseLabel}
          confirmPhrasePlaceholder={options.confirmPhrasePlaceholder}
        />
      ) : undefined}
    </ConfirmContext.Provider>
  );
};
