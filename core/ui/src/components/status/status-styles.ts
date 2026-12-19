import type { StatusOrNeutral } from "@checkstack/common";

/**
 * Tailwind classes per status kind. `text` is the AA-safe text colour (the
 * `-text` token variant, >= 4.5:1 on surface/ground/inset); `fill` and
 * `border` use the graphic token (>= 3:1). There is deliberately no tinted
 * background: status is carried by the glyph shape plus the word, never by a
 * coloured chip.
 */
export const statusKindStyles: Record<
  StatusOrNeutral,
  { text: string; fill: string; border: string }
> = {
  up: {
    text: "text-status-up-text",
    fill: "bg-status-up",
    border: "border-status-up",
  },
  degraded: {
    text: "text-status-degraded-text",
    fill: "bg-status-degraded",
    border: "border-status-degraded",
  },
  down: {
    text: "text-status-down-text",
    fill: "bg-status-down",
    border: "border-status-down",
  },
  maintenance: {
    text: "text-status-maintenance-text",
    fill: "bg-status-maintenance",
    border: "border-status-maintenance",
  },
  nodata: {
    text: "text-status-nodata-text",
    fill: "bg-status-nodata",
    border: "border-status-nodata",
  },
  paused: {
    text: "text-muted-foreground",
    fill: "bg-muted-foreground",
    border: "border-border-strong",
  },
  neutral: {
    text: "text-muted-foreground",
    fill: "bg-muted-foreground",
    border: "border-border",
  },
};
