import { userFacingErrorText } from "@checkstack/common";
import { createRegisteredContext } from "./registered-context";

/**
 * The slice of the toast API the mutation wrapper needs. The host's
 * `ToastProvider` (in `@checkstack/ui`) provides it, so frontend-api stays free
 * of a UI dependency. Without a provider (unit tests, headless renders) a
 * mutation's `toast` option is a no-op.
 */
export interface MutationFeedbackApi {
  success: (message: string) => void;
  error: (message: string) => void;
}

/** Registered (singleton) so a runtime plugin's bundle sees the host's provider. */
export const MutationFeedbackContext = createRegisteredContext<
  MutationFeedbackApi | undefined
>("checkstack.frontend-api.mutation-feedback");

/**
 * Declarative toast feedback of a mutation: `useMutation({ toast: { ok, fail } })`.
 *
 * - `ok` is shown on success. A function receives the result and the variables,
 *   and returns nothing when a dialog with the result says it already.
 * - `fail` names the action that failed; the toast reads
 *   `"{fail}: {error message}"`, truncated to 100 characters. A function
 *   receives the variables (e.g. to name the item). Omit it when the caller
 *   reports the failure itself (an inline field error).
 */
export interface MutationToast<TData, TVariables> {
  ok?: string | ((data: TData, variables: TVariables) => string | undefined);
  fail?: string | ((variables: TVariables) => string);
}

const MAX_TOAST_MESSAGE_LENGTH = 100;

/** Truncate to 100 characters, replacing the tail with an ellipsis. */
export function truncateToastMessage({ message }: { message: string }): string {
  if (message.length <= MAX_TOAST_MESSAGE_LENGTH) return message;
  return `${message.slice(0, MAX_TOAST_MESSAGE_LENGTH - 1)}…`;
}

/** The canonical error toast text: `"{action}: {message}"`, truncated. */
export function formatFailureToast({
  action,
  error,
}: {
  action: string;
  error: unknown;
}): string {
  return truncateToastMessage({
    message: `${action}: ${userFacingErrorText({ error })}`,
  });
}

/** Show the success toast of a mutation, if it declares one. */
export function notifyMutationSuccess<TData, TVariables>({
  feedback,
  toast,
  data,
  variables,
}: {
  feedback: MutationFeedbackApi | undefined;
  toast: MutationToast<TData, TVariables> | undefined;
  data: TData;
  variables: TVariables;
}): void {
  if (!feedback || !toast?.ok) return;
  const text = typeof toast.ok === "function" ? toast.ok(data, variables) : toast.ok;
  if (text) feedback.success(text);
}

/** Show the failure toast of a mutation, if it declares one. */
export function notifyMutationFailure<TData, TVariables>({
  feedback,
  toast,
  error,
  variables,
}: {
  feedback: MutationFeedbackApi | undefined;
  toast: MutationToast<TData, TVariables> | undefined;
  error: unknown;
  variables: TVariables;
}): void {
  if (!feedback || !toast || toast.fail === undefined) return;
  const action =
    typeof toast.fail === "function" ? toast.fail(variables) : toast.fail;
  feedback.error(formatFailureToast({ action, error }));
}
