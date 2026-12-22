import type { NotificationFailureKind } from "./strategy";

/**
 * How to report an HTTP status a service refused a message with: a service that
 * is overloaded or down is worth another try, a rejected request (a wrong token,
 * an unknown address, a bad payload) gets the same answer every time.
 */
export function failureOfStatus({
  status,
}: {
  status: number;
}): NotificationFailureKind {
  const transient = status === 408 || status === 425 || status === 429;
  return status >= 400 && status < 500 && !transient ? "permanent" : "retryable";
}
