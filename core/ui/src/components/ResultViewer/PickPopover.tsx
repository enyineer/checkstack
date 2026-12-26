import { createRegisteredContext } from "../../utils/registered-context";
import React, { useContext, useRef, useState } from "react";
import { cn, focusRing, touchTarget } from "../../utils";
import { Button } from "../Button";
import { CancelButton } from "../CancelButton";
import { Popover, PopoverAnchor, PopoverContent } from "../Popover";
import { defaultPickSentence } from "./highlights.logic";
import type { ResultPick } from "./types";

/** Host-supplied sentence for a pick ("Status code is 503"). */
export type DescribePick = (pick: ResultPick) => string;

/** Carries the host's `describePick` down to every pickable value. */
export const PickDescribeContext = createRegisteredContext<DescribePick | undefined>(
  "ui.PickDescribeContext",
);

export interface PickableValueProps {
  pick: ResultPick;
  onPick: (pick: ResultPick) => void;
  /** Accessible name of the value button ("Add rule for $.status, value ..."). Unused for `inline`. */
  ariaLabel: string;
  className?: string;
  children: React.ReactNode;
  /**
   * `button` (default): the value is its own focusable button. `inline`: the
   * value sits inside an interactive row that owns the keyboard (the result
   * tree's `treeitem`, where Enter opens the popover), so it is a plain
   * clickable span - a button inside a treeitem is a nested interactive
   * control that assistive technology still focuses.
   */
  trigger?: "button" | "inline";
  /** Controlled open state (the tree opens it with Enter). Uncontrolled when omitted. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Where focus goes when the popover closes. Default: back to the value
   * button. The tree passes its row so the roving focus stays on the row.
   */
  onRestoreFocus?: () => void;
}

/**
 * A pickable value of the result viewer: clicking it opens a small popover
 * anchored to it with the suggested rule sentence and "Add rule";
 * Shift+click adds the rule directly. The sentence comes from the host's
 * `describePick` (via {@link PickDescribeContext}), else
 * `defaultPickSentence`.
 */
export function PickableValue({
  pick,
  onPick,
  ariaLabel,
  className,
  children,
  trigger = "button",
  open,
  onOpenChange,
  onRestoreFocus,
}: PickableValueProps): React.ReactElement {
  const describe = useContext(PickDescribeContext);
  const [innerOpen, setInnerOpen] = useState(false);
  const isOpen = open ?? innerOpen;
  const setOpen = (next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setInnerOpen(next);
  };
  const addRef = useRef<HTMLButtonElement>(null);
  const sentence = isOpen ? (describe?.(pick) ?? defaultPickSentence(pick)) : "";
  const onTriggerClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (event.shiftKey) {
      setOpen(false);
      onPick(pick);
      return;
    }
    setOpen(!isOpen);
  };
  const triggerClass = cn(
    className,
    "rounded-sm text-left underline decoration-dotted decoration-muted-foreground underline-offset-2 hover:bg-hover hover:decoration-solid",
    trigger === "inline" ? "cursor-pointer" : cn(focusRing, touchTarget),
    isOpen && "bg-hover decoration-solid",
  );
  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        {trigger === "inline" ? (
          // clickable-ok: inline trigger inside a treeitem that owns the keyboard (Enter opens the popover); a nested button would be a nested control
          <span
            data-pick-trigger=""
            data-open={isOpen ? "" : undefined}
            onClick={onTriggerClick}
            className={triggerClass}
          >
            {children}
          </span>
        ) : (
          <button
            type="button"
            aria-label={ariaLabel}
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            onClick={onTriggerClick}
            className={triggerClass}
          >
            {children}
          </button>
        )}
      </PopoverAnchor>
      <PopoverContent
        align="start"
        // Values near the bottom of a docked or drawer test panel must flip
        // up instead of opening below the screen edge with "Add rule" cut off.
        avoidCollisions
        collisionPadding={12}
        className="w-72 p-3 font-sans"
        aria-label="Add a rule for this value"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          addRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (!onRestoreFocus) return;
          event.preventDefault();
          onRestoreFocus();
        }}
        // The popover is portalled but React events still bubble to the
        // tree row and the viewer's shortcuts: keep them inside.
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <p className="text-xs text-muted-foreground">Suggested rule</p>
        <p className="mt-0.5 break-words text-sm font-medium text-foreground">{sentence}</p>
        <div className="mt-3 flex items-center justify-end gap-2">
          <CancelButton size="sm" onClick={() => setOpen(false)} />
          <Button
            ref={addRef}
            size="sm"
            onClick={() => {
              setOpen(false);
              onPick(pick);
            }}
          >
            Add rule
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Tip: Shift+click a value adds its rule directly.</p>
      </PopoverContent>
    </Popover>
  );
}
