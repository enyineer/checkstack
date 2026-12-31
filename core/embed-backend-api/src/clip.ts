import { WIDGET_DATA_LIMITS } from "@checkstack/embed-common";

/**
 * Shorten a text somebody wrote (a name, a description) to what a widget field
 * holds. A payload with ONE text over the limit of its DTO is refused as a
 * whole, so clip every text whose length another plugin decides.
 */
export function clipLabel({
  text,
  max = WIDGET_DATA_LIMITS.maxLabelLength,
}: {
  text: string;
  max?: number;
}): string {
  return text.length <= max ? text : `${text.slice(0, max - 3).trimEnd()}...`;
}
