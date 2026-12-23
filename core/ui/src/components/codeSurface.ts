/**
 * The one look of a box that holds code or a value to copy. Shared by
 * `CodeBlock` and `CopyableValue`, so two of them on one page are the same box
 * with the copy button in the same place.
 */
export const CODE_SURFACE_CLASS =
  "rounded border border-border bg-surface-inset font-mono text-xs text-foreground";

/**
 * Text that keeps its line breaks: long lines wrap on a phone, where sideways
 * scrolling hides most of the line, and scroll sideways from `sm` up.
 */
export const CODE_LINES_CLASS =
  "whitespace-pre-wrap [overflow-wrap:anywhere] sm:whitespace-pre sm:[overflow-wrap:normal]";

/** Text that wraps at every width. */
export const CODE_WRAP_CLASS = "whitespace-pre-wrap [overflow-wrap:anywhere]";
