/**
 * Pure helpers of the channel card: the outcome of a test notification and the
 * form after a save. Kept out of
 * the component so the fallback logic (a failing test must always yield a
 * copyable message, even when the backend omits `error`) is unit-testable.
 */
import { extractErrorMessage } from "@checkstack/common";
import { listSecretFieldKeys, type JsonSchema } from "@checkstack/ui";

/** Result contract returned by the `sendTestNotification` procedure. */
export interface ChannelTestResult {
  success: boolean;
  error?: string;
}

/**
 * Derive the inline error message to show for a channel test outcome, or `null`
 * when the test succeeded. A failed result with no `error` still yields a
 * message so the operator never sees a silent failure.
 */
export function deriveTestErrorMessage(result: ChannelTestResult): string | null {
  if (result.success) return null;
  // A blank `error` ("") is as useless as a missing one, and an empty string
  // is falsy where the card renders it: the failure vanished entirely.
  const { error } = result;
  if (error !== undefined && error.trim() !== "") return error;
  return "The test notification failed, but the channel returned no error detail.";
}

/**
 * Derive the inline error message for a rejected test mutation - a transport or
 * auth failure that never produced the success/error contract above.
 */
export function deriveTestRejectionMessage(error: unknown): string {
  return extractErrorMessage(error, "Could not send the test notification.");
}

/**
 * The form after a save: the secrets that were just stored leave it (a typed
 * value and the request to remove one alike). A secret changed again while the
 * save was running stays, because it is not stored yet.
 */
export function withoutSavedSecrets({
  schema,
  saved,
  current,
}: {
  schema: JsonSchema;
  saved: Record<string, unknown>;
  current: Record<string, unknown>;
}): Record<string, unknown> {
  const secretKeys = new Set(listSecretFieldKeys(schema));
  return Object.fromEntries(
    Object.entries(current).filter(([key, value]) => !secretKeys.has(key) || value !== saved[key]),
  );
}
