import { resolveText } from "@checkstack/common";
import type { NotificationInstructions } from "./strategy";

/**
 * Resolve a channel's guidance text to a string: a function receives the
 * installation's public base URL, and the resulting `Text` becomes a string.
 * Returns `undefined` when the channel declares none.
 */
export function resolveNotificationInstructions({
  instructions,
  publicBaseUrl,
}: {
  instructions: NotificationInstructions | undefined;
  publicBaseUrl: string | undefined;
}): string | undefined {
  if (instructions === undefined) return undefined;
  return resolveText(
    typeof instructions === "function"
      ? instructions({ publicBaseUrl })
      : instructions,
  );
}
