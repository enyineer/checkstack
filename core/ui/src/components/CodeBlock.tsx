import * as React from "react";
import { cn, focusRing } from "../utils";
import { CopyButton } from "./CopyButton";
import { CODE_LINES_CLASS, CODE_SURFACE_CLASS, CODE_WRAP_CLASS } from "./codeSurface";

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
  /** Wrap long lines at every width. Default false: they wrap on a phone and scroll sideways from `sm` up. */
  wrap?: boolean;
  /** Show a copy button; the string names the copied thing ("Install command"). */
  copyLabel?: string;
  /** Runs when the code was copied, with the button or by hand. */
  onCopied?: () => void;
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
  onCopied,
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
        onCopy={onCopied}
        className={cn(
          CODE_SURFACE_CLASS,
          "overflow-auto p-3",
          wrap ? CODE_WRAP_CLASS : CODE_LINES_CLASS,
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
          onCopied={onCopied}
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
