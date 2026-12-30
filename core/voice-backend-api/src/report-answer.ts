/**
 * What a provider says when the callee's answer could not be stored. Never
 * followed by a confirmation: the alert is still open.
 */
export const ANSWER_NOT_RECORDED_TEXT =
  "Your answer could not be recorded. The alert is still open. Please acknowledge it in Checkstack.";

/** Waits between the attempts; short, a caller is on the line. */
const RETRY_DELAYS_MS = [200, 800];

/**
 * Report a callee's answer to the platform, trying again when it fails.
 * False when it could not be stored: the provider must then not confirm it.
 */
export async function reportAnswer({
  report,
  onFailure,
  delaysMs = RETRY_DELAYS_MS,
}: {
  report: () => Promise<void>;
  onFailure?: (error: unknown) => void;
  delaysMs?: readonly number[];
}): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    try {
      await report();
      return true;
    } catch (error) {
      onFailure?.(error);
      const delay = delaysMs[attempt];
      if (delay === undefined) return false;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
