import { cn } from "../utils";

export interface NoValueProps {
  /**
   * What the empty place means, when there is a word for it: "Never" for a time
   * that has not come, "Nobody" for a person, "Everyone" for a missing limit.
   * Write "Unknown" only when Checkstack tried to find out and could not.
   * Without it a hyphen is shown.
   */
  word?: string;
  /** What a screen reader says instead of the hyphen. */
  ariaLabel?: string;
  className?: string;
}

/**
 * The place of a value that is not there, in a table cell or a list of facts.
 * One look for all of them: a word where it says something, else a muted hyphen
 * that a screen reader reads as "None".
 */
export const NoValue = ({ word, ariaLabel = "None", className }: NoValueProps) => (
  <span className={cn("text-muted-foreground", className)}>
    {word ?? (
      <>
        <span aria-hidden>-</span>
        <span className="sr-only">{ariaLabel}</span>
      </>
    )}
  </span>
);
