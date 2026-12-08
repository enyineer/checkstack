import * as React from "react";
import { cn } from "../../utils";

export type StatusTone = "ok" | "warn" | "error" | "info" | "neutral";

// Text colour only, on the chip's own opaque surface: Porcelain carries
// status by shape + word, never by a tinted fill. The `-text` token variants
// are AA-safe on surface/ground/inset.
const toneClass: Record<StatusTone, string> = {
  ok: "text-status-up-text",
  warn: "text-status-degraded-text",
  error: "text-status-down-text",
  info: "text-muted-foreground",
  neutral: "text-muted-foreground",
};

/**
 * Severity sort order via CSS flex `order`, so the most urgent signal always
 * sits left regardless of plugin registration order: error -> warn -> info ->
 * neutral -> ok. Only takes effect when chips share a flex container (every
 * `SystemStateBadgesSlot` render site wraps them in one).
 */
const orderClass: Record<StatusTone, string> = {
  error: "order-1",
  warn: "order-2",
  info: "order-3",
  neutral: "order-4",
  ok: "order-5",
};

export interface StatusIconChipProps {
  /** Severity tone driving the icon colour. */
  tone: StatusTone;
  /** Lucide-style icon component. */
  icon: React.ComponentType<{ className?: string }>;
  /** Full description: shown on hover/focus and exposed to assistive tech. */
  label: string;
  className?: string;
}

/**
 * A compact icon-only status chip with the full label revealed on
 * hover/focus (and via `aria-label`).
 *
 * @deprecated No in-repo consumers remain: the per-system state badge fillers
 * render `StatusBadge` (glyph + word) driven by `StatusKind`. Kept only so
 * third-party plugins keep compiling; it will be removed. This is the pre-Porcelain
 * `StatusBadge`, kept for the system state badge row
 * (`SystemStateBadgesSlot`) until those fillers move to `CountPill` /
 * `StatusGlyph`. For a status with a visible word, use `StatusBadge`.
 */
export const StatusIconChip: React.FC<StatusIconChipProps> = ({
  tone,
  icon: Icon,
  label,
  className,
}) => {
  return (
    <span
      className={cn(
        "group/status-badge relative inline-flex shrink-0",
        orderClass[tone],
        className,
      )}
    >
      <span
        role="img"
        aria-label={label}
        tabIndex={0}
        className={cn(
          "inline-flex size-6 items-center justify-center rounded border border-border bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring",
          toneClass[tone],
        )}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-[100] mb-1.5 -translate-x-1/2 whitespace-nowrap rounded border border-border bg-popover px-2 py-1 text-xs text-popover-foreground opacity-0 shadow-float group-hover/status-badge:visible group-hover/status-badge:opacity-100 group-focus-within/status-badge:visible group-focus-within/status-badge:opacity-100"
      >
        {label}
      </span>
    </span>
  );
};
