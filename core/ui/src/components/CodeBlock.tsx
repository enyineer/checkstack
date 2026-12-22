import * as React from "react";
import { cn, focusRing } from "../utils";
import { CopyButton } from "./CopyButton";

/** Max heights a {@link CodeBlock} scrolls at. */
const MAX_HEIGHT_CLASS = {
  sm: "max-h-40",
  md: "max-h-64",
  lg: "max-h-96",
  none: "",
} as const;

export interface CodeBlockProps {
  /** The text to show, verbatim (line breaks and indentation kept). */
  code: string;
  /**
   * Accessible name of the scrollable region (a keyboard user must be able to
   * reach and scroll it): "Response body", "Install command".
   */
  ariaLabel: string;
  /** Scroll vertically beyond this height. Default `md` (16rem); `none` grows. */
  maxHeight?: keyof typeof MAX_HEIGHT_CLASS;
  /** Wrap long lines instead of scrolling sideways. Default false. */
  wrap?: boolean;
  /** Show a copy button; the string names the copied thing ("Install command"). */
  copyLabel?: string;
  className?: string;
}

/**
 * Read-only code, output or payload: an opaque inset block in the mono face.
 * Pass `copyLabel` to add the copy button (a block users will paste somewhere
 * should have one). For a value that is copied as the PRIMARY action (a token,
 * a URL) use `CopyableValue`; for a diff, render your own rows.
 */
export function CodeBlock({
  code,
  ariaLabel,
  maxHeight = "md",
  wrap = false,
  copyLabel,
  className,
}: CodeBlockProps): React.ReactElement {
  return (
    // `min-w-0`: as a grid or flex child the block scrolls a long line itself
    // instead of widening its parent (a dialog would overflow sideways).
    <div className={cn("relative min-w-0", className)}>
      <pre
        // A scrollable region must be focusable, or a keyboard user cannot scroll it.
        tabIndex={0}
        role="region"
        aria-label={ariaLabel}
        className={cn(
          "overflow-auto rounded border border-border bg-surface-inset p-3 font-mono text-xs text-foreground",
          wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre",
          MAX_HEIGHT_CLASS[maxHeight],
          copyLabel && "pr-11",
          focusRing,
        )}
      >
        {code}
      </pre>
      {copyLabel && (
        <CopyButton
          value={code}
          label={copyLabel}
          size="sm"
          variant="ghost"
          className="absolute right-1.5 top-1.5 bg-surface-inset"
        />
      )}
    </div>
  );
}

/** An identifier, flag or short snippet inside a sentence ("`--force`"). */
export const InlineCode = React.forwardRef<
  HTMLElement,
  React.HTMLAttributes<HTMLElement>
>(({ className, ...props }, ref) => (
  <code
    ref={ref}
    className={cn(
      "rounded bg-surface-inset px-1 py-0.5 font-mono text-[0.9em] text-foreground [overflow-wrap:anywhere]",
      className,
    )}
    {...props}
  />
));
InlineCode.displayName = "InlineCode";
