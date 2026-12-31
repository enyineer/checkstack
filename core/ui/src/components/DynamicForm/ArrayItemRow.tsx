import React, { useState } from "react";
import { ActionIcon } from "../ActionIcon";
import { Button } from "../Button";
import { ConfirmationModal } from "../ConfirmationModal";
import { actionWording } from "../confirmActions.logic";
import { isArrayItemNonTrivial } from "./utils";

/**
 * A single editable row in the array editor. Wraps the rendered item field with
 * a remove button. Removal of a NON-trivial item (one that holds any
 * user-entered value) is gated behind the shared accessible
 * {@link ConfirmationModal}; empty / just-added rows are removed immediately so
 * the common "add then change my mind" flow stays frictionless.
 */
export const ArrayItemRow: React.FC<{
  item: unknown;
  label: string;
  /** Object rows get a titled header; a single-input row keeps its own label. */
  isObject: boolean;
  onRemove: () => void;
  children: React.ReactNode;
}> = ({ item, label, isObject, onRemove, children }) => {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const wording = actionWording({
    action: "remove",
    type: "item",
    name: label,
    effect: "What you entered for it is removed too.",
  });

  const handleRemoveClick = () => {
    if (isArrayItemNonTrivial(item)) {
      setConfirmOpen(true);
      return;
    }
    onRemove();
  };

  const removeButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={handleRemoveClick}
      aria-label={`Remove ${label}`}
      className="gap-1 text-destructive"
    >
      <ActionIcon kind="remove" className="size-3.5" />
      Remove
    </Button>
  );

  return (
    <div className="group">
      {isObject ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground">{label}</span>
            {removeButton}
          </div>
          {children}
        </div>
      ) : (
        <div className="relative rounded-lg border border-border bg-card p-4 [@media(pointer:coarse)]:pt-6">
          {/* Inside the card, on the label's line - never hanging off a corner. */}
          <div className="absolute right-2 top-2 [@media(pointer:coarse)]:top-0">{removeButton}</div>
          {children}
        </div>
      )}
      <ConfirmationModal
        open={confirmOpen}
        onOpenChange={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          onRemove();
        }}
        title={wording.title}
        description={wording.sentence}
        confirmLabel={wording.button}
        tone="danger"
      />
    </div>
  );
};
