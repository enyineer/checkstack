import { userFacingErrorText } from "@checkstack/common";
import type { useToast } from "../components/ToastProvider";

/**
 * Shape of the toast API exposed by {@link useToast}. Re-derived from
 * the hook's return type so the helpers stay in lock-step with any
 * future additions to the toast surface.
 */
export type ToastApi = ReturnType<typeof useToast>;

const MAX_TOAST_MESSAGE_LENGTH = 100;

/**
 * Truncate `message` to `MAX_TOAST_MESSAGE_LENGTH` characters, replacing
 * the tail with an ellipsis. Used to keep error toasts readable when
 * upstream payloads carry verbose stack traces.
 */
function truncate(message: string): string {
  if (message.length <= MAX_TOAST_MESSAGE_LENGTH) return message;
  return `${message.slice(0, MAX_TOAST_MESSAGE_LENGTH - 1)}…`;
}

/**
 * toastSuccess - shorthand for `toast.success(action)`.
 *
 * `action` is a short sentence with a full stop: `"Changes saved."`,
 * `"Health check created."` (`CHANGES_SAVED` and `doneText` of
 * `@checkstack/common`).
 */
export function toastSuccess(toast: ToastApi, action: string): void {
  toast.success(action);
}

/**
 * toastError - render an error toast in the canonical
 * `"{action}: {message}"` format, truncated to 100 characters.
 *
 * Funnels the unknown `error` through {@link userFacingErrorText} so
 * callers don't have to narrow at every call site.
 */
export function toastError(
  toast: ToastApi,
  action: string,
  error: unknown,
): void {
  const message = userFacingErrorText({ error });
  toast.error(truncate(`${action}: ${message}`));
}

/** Options of {@link withToast}. */
export interface WithToastOptions {
  /** Shown on success (a verb phrase). Omit when the UI change is the feedback. */
  ok?: string;
  /** The action; the toast reads `"{fail}: {message}"`. */
  fail: string;
  /**
   * Return true for an error the caller reports inline instead (for example a
   * field-level validation message): no failure toast is shown for it.
   */
  suppress?: (error: unknown) => boolean;
}

/** Outcome of {@link withToast}. */
export type WithToastResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: unknown };

/**
 * withToast - await `promise` and report the outcome as a toast, for a flow
 * that is not a single `useMutation` (several awaits, a non-oRPC call such as
 * the auth client). A rejection shows `"{fail}: {message}"` (truncated to 100
 * characters) and resolves `{ ok: false, error }`; success shows `ok` when
 * given and resolves `{ ok: true, value }`. It never throws.
 *
 * ```ts
 * const result = await withToast(toast, fetch("/api/my-plugin/import", { method: "POST" }), {
 *   fail: "Import failed",
 * });
 * if (result.ok) navigate("/");
 * ```
 */
export async function withToast<T>(
  toast: ToastApi,
  promise: Promise<T>,
  { ok, fail, suppress }: WithToastOptions,
): Promise<WithToastResult<T>> {
  try {
    const value = await promise;
    if (ok) toast.success(ok);
    return { ok: true, value };
  } catch (error) {
    if (!suppress?.(error)) toastError(toast, fail, error);
    return { ok: false, error };
  }
}
