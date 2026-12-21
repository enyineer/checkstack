/**
 * Pure presentation logic for the Queue Runtime panel. Status itself comes
 * from the common `jobStateToKind` mapper (completed up, failed down, every
 * other state a neutral word); this module only keeps the small helpers the
 * markup needs, so they stay unit-testable.
 */

/** Returns true when a job has been retried (attempts beyond the first run). */
export const hasRetried = (attempts: number): boolean => attempts > 1;

/**
 * A readable name for a queue ("oncall-page-step" becomes "Oncall page step"),
 * so the job list never shows a raw queue id.
 */
export const humanizeQueueName = ({ name }: { name: string | undefined }): string => {
  if (!name) return "Unnamed queue";
  const words = name.replaceAll(/[-_:.]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
