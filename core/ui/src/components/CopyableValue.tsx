import React, { useEffect, useRef } from "react";
import { CopyButton } from "./CopyButton";
import { Alert, AlertDescription } from "./Alert";
import { cn, focusRing } from "../utils";

const MAX_HEIGHT_CLASS = {
  sm: "max-h-40",
  md: "max-h-64",
  lg: "max-h-96",
} as const;

export interface CopyableValueProps {
  /** The value to display and copy to the clipboard. */
  value: string;
  /**
   * Human-readable name for the value, used for the copy button's aria-label
   * and the success toast (e.g. `"API key"` -> `"API key copied"`). Defaults to
   * `"Value"`.
   */
  label?: string;
  /**
   * When true, render a warning callout above the value and style it for a
   * "shown once" secret (the value is auto-selected on mount so it can be copied
   * straight away via the keyboard).
   */
  shownOnce?: boolean;
  /**
   * Message shown in the warning callout when `shownOnce` is true. Defaults to a
   * generic "copy it now" warning.
   */
  warningMessage?: string;
  /**
   * When true, keep the value's line breaks and indentation (a config file, a
   * multi-line command) and scroll horizontally instead of breaking lines.
   */
  multiline?: boolean;
  /**
   * Single line: the value ends in an ellipsis instead of wrapping (a URL, an
   * address, a token in a row). The full value is the tooltip and is what is
   * copied.
   */
  truncate?: boolean;
  /**
   * `multiline` only: scroll vertically beyond this height. `sm` 10rem, `md`
   * 16rem, `lg` 24rem. Default: grow with the content.
   */
  maxHeight?: "sm" | "md" | "lg";
  /**
   * Lay out in text flow (`inline-flex`, no outer spacing) so the value and
   * its button sit in a row or a sentence instead of a block.
   */
  inline?: boolean;
  /** Optional className for the outer wrapper. */
  className?: string;
}

/**
 * A monospace value paired with a copy-to-clipboard button and toast feedback.
 *
 * Generalises the duplicated secret/value-copy patterns (auth application
 * secrets, status-page DNS records). With `shownOnce` it renders a warning
 * callout and auto-selects the value on mount so keyboard users can copy it
 * immediately.
 */
export const CopyableValue: React.FC<CopyableValueProps> = ({
  value,
  label = "Value",
  shownOnce = false,
  warningMessage = "Copy this now - it will not be shown again.",
  multiline = false,
  truncate = false,
  maxHeight,
  inline = false,
  className,
}) => {
  const valueRef = useRef<HTMLElement>(null);

  // Auto-select a "shown once" value on mount so it can be copied via the
  // keyboard without first reaching for the mouse.
  useEffect(() => {
    if (!shownOnce) return;
    const node = valueRef.current;
    if (!node) return;
    const selection = globalThis.getSelection?.();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
  }, [shownOnce]);

  return (
    <div className={cn(inline ? "inline-flex max-w-full" : "space-y-2", className)}>
      {shownOnce && (
        <Alert variant="warning">
          <AlertDescription>{warningMessage}</AlertDescription>
        </Alert>
      )}
      <div
        className={cn(
          "flex min-w-0 gap-2",
          multiline ? "items-start" : "items-center",
        )}
      >
        <code
          ref={valueRef}
          // An identifier shown on purpose: exempt from the E2E id-leak guard.
          data-id-display=""
          // A horizontally scrollable region must be reachable by keyboard.
          tabIndex={multiline ? 0 : undefined}
          title={truncate ? value : undefined}
          className={cn(
            multiline && focusRing,
            "min-w-0 flex-1 rounded bg-muted px-2 py-1 font-mono text-sm text-foreground",
            // `anywhere` (not `break-all`): wrap at spaces first, so a command
            // keeps its URL on one line, and split inside a word only when that
            // word alone is wider than the box (a long token or secret).
            multiline
              ? cn(
                  "overflow-auto whitespace-pre py-2",
                  maxHeight && MAX_HEIGHT_CLASS[maxHeight],
                )
              : truncate
                ? "truncate"
                : "[overflow-wrap:anywhere]",
          )}
        >
          {value}
        </code>
        <CopyButton
          value={value}
          label={label}
          size="sm"
          className="shrink-0"
        />
      </div>
    </div>
  );
};
CopyableValue.displayName = "CopyableValue";
