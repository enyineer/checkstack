import React, { useEffect, useId, useRef, useState } from "react";
import { cn } from "../utils";
import { Button } from "./Button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogCancel,
} from "./Dialog";
import { FormError } from "./FormError";
import { Input } from "./Input";
import { Label } from "./Label";
import { Spinner } from "./Spinner";
import { AlertTriangle, Info } from "lucide-react";
import type { Tone } from "./tone";
import type { IconComponent } from "./primitive-props";

export interface ConfirmationModalProps {
  open: boolean;
  /** Asks to close with `false`; never called while `pending`. */
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  /** The question: "Verb name?". */
  title: string;
  /** One sentence on what happens. Leave it out rather than repeat the title. */
  description?: React.ReactNode;
  /** The verb of the title: "Delete team". */
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: Extract<Tone, "danger" | "warning" | "info">;
  /** The action runs: the dialog cannot be closed and the button shows a spinner. */
  pending?: boolean;
  /** Button text while `pending`: "Deleting...". Default: `confirmLabel`. */
  pendingLabel?: string;
  /** Why the last try failed, shown above the buttons. */
  error?: string;
  /**
   * Which button is the filled one with the initial focus. `cancel` is for a
   * question where the safe answer is the usual one (losing unsaved edits):
   * the confirm button is then outlined in red.
   */
  mainAction?: "confirm" | "cancel";
  /**
   * When set, gates the confirm button behind a typed-phrase challenge: an
   * input is rendered and confirm stays disabled until the user types this
   * exact phrase. Used for high-blast-radius actions (e.g. plugin
   * install/uninstall). Omit for the standard confirm-on-click behavior.
   */
  confirmPhrase?: string;
  /**
   * Optional label rendered above the typed-phrase input. Defaults to a
   * "Type `<phrase>` to confirm:" prompt. Only used when `confirmPhrase` is set.
   */
  confirmPhraseLabel?: React.ReactNode;
  /** Placeholder for the typed-phrase input. Only used with `confirmPhrase`. */
  confirmPhrasePlaceholder?: string;
}

/**
 * Pure predicate for the typed-phrase gate: confirm is allowed only when no
 * phrase is required, or the typed value matches the required phrase exactly.
 * Extracted so the enable/disable logic is unit-testable without a DOM.
 */
export const isConfirmPhraseSatisfied = ({
  confirmPhrase,
  typedValue,
}: {
  confirmPhrase?: string;
  typedValue: string;
}): boolean => confirmPhrase === undefined || typedValue === confirmPhrase;

type ConfirmationTone = NonNullable<ConfirmationModalProps["tone"]>;

export const confirmationVariantStyles: Record<
  ConfirmationTone,
  { icon: string; Icon: IconComponent }
> = {
  // Porcelain: the icon carries the status colour on its own (no tinted
  // circle). Only danger and warning wear a warning triangle; a harmless
  // question wears an info sign, never a check mark: nothing has happened yet.
  danger: {
    icon: "text-status-down-text",
    Icon: AlertTriangle,
  },
  warning: {
    icon: "text-status-degraded-text",
    Icon: AlertTriangle,
  },
  info: {
    icon: "text-muted-foreground",
    Icon: Info,
  },
};

/**
 * The shared {@link Button} variant of the confirm button. When confirming is
 * the main action it is the one filled button: red for `danger` (something is
 * lost), dark otherwise. When staying is the main action it is outlined in red.
 */
export const confirmButtonVariant = ({
  tone,
  mainAction = "confirm",
}: {
  tone: ConfirmationTone;
  mainAction?: ConfirmationModalProps["mainAction"];
}): "destructiveSolid" | "destructive" | "primary" => {
  if (mainAction === "cancel") return "destructive";
  return tone === "danger" ? "destructiveSolid" : "primary";
};

/**
 * The dialog behind `useConfirm()`, built on the accessible {@link Dialog}
 * primitive: focus trap, Escape, focus restoration and scroll lock come from
 * it. Pages ask through `useConfirm()`; mount this directly only when the
 * dialog body holds live inputs.
 */
export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  pending = false,
  pendingLabel,
  error,
  mainAction = "confirm",
  confirmPhrase,
  confirmPhraseLabel,
  confirmPhrasePlaceholder,
}) => {
  const styles = confirmationVariantStyles[tone];
  const inputId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [typedValue, setTypedValue] = useState("");
  const stayIsMain = mainAction === "cancel";

  // Reset the typed challenge whenever the modal (re)opens so a previous
  // attempt never carries over into a fresh confirmation.
  useEffect(() => {
    if (open) setTypedValue("");
  }, [open]);

  const phraseSatisfied = isConfirmPhraseSatisfied({
    confirmPhrase,
    typedValue,
  });

  const cancelButton = (
    <DialogCancel
      key="cancel"
      ref={cancelRef}
      disabled={pending}
      variant={stayIsMain ? "primary" : "secondary"}
    >
      {cancelLabel}
    </DialogCancel>
  );
  const confirmButton = (
    <Button
      key="confirm"
      variant={confirmButtonVariant({ tone, mainAction })}
      onClick={onConfirm}
      disabled={pending || !phraseSatisfied}
      type="button"
    >
      {pending && <Spinner />}
      {/* Live, so the change to "Deleting..." is read out. */}
      <span aria-live="polite">
        {pending ? (pendingLabel ?? confirmLabel) : confirmLabel}
      </span>
    </Button>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // One signal for Escape, a click outside and the close button. None of
        // them ends a running action.
        if (!next && !pending) onOpenChange(false);
      }}
    >
      <DialogContent
        size="sm"
        closeDisabled={pending}
        onOpenAutoFocus={(event) => {
          if (!stayIsMain) return;
          event.preventDefault();
          cancelRef.current?.focus();
        }}
      >
        <DialogHeader>
          <div className="flex items-start gap-4">
            <div className="shrink-0">
              <styles.Icon className={cn("h-5 w-5", styles.icon)} aria-hidden="true" />
            </div>
            <div className="flex-1 min-w-0">
              <DialogTitle>{title}</DialogTitle>
              <ConfirmationMessage message={description} />
            </div>
          </div>
        </DialogHeader>
        {confirmPhrase === undefined ? undefined : (
          <div className="space-y-2">
            <Label htmlFor={inputId}>
              {confirmPhraseLabel ?? (
                <>
                  Type{" "}
                  <code className="px-1 py-0.5 rounded bg-muted text-xs [overflow-wrap:anywhere]">
                    {confirmPhrase}
                  </code>{" "}
                  to confirm:
                </>
              )}
            </Label>
            <Input
              id={inputId}
              value={typedValue}
              onChange={(e) => setTypedValue(e.target.value)}
              disabled={pending}
              autoFocus
              autoComplete="off"
              placeholder={confirmPhrasePlaceholder}
            />
          </div>
        )}
        {error && !pending ? <FormError>{error}</FormError> : undefined}
        <DialogFooter>
          {/* The main button is last: right on a wide screen, on top on a phone. */}
          {stayIsMain ? [confirmButton, cancelButton] : [cancelButton, confirmButton]}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** The description, or nothing at all: an empty one would leave a band of space. */
const ConfirmationMessage: React.FC<{ message: React.ReactNode }> = ({ message }) => {
  if (message === undefined || message === null || message === false || message === "") return null;
  if (typeof message === "string" || typeof message === "number") {
    return <DialogDescription className="mt-2">{message}</DialogDescription>;
  }
  return (
    // Rich messages hold paragraphs, lists and controls, which a <p> must not
    // contain, so render the description as a div.
    <DialogDescription asChild className="mt-2">
      <div>{message}</div>
    </DialogDescription>
  );
};
