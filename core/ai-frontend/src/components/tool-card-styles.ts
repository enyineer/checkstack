/**
 * Shared visual treatment for the inline tool cards (ConfirmCardView,
 * AppliedCardView). Both cards share the same premium container chrome so the
 * proposed/applied pair reads as a matched set, differentiated only by the
 * status tone driving the left accent stripe and the status pill.
 *
 * Tone is the colorblind-safe status triad (ok/warn/down).
 */
import { statusKindStyles } from "@checkstack/ui";

export type ToolCardTone = "ok" | "warn" | "down";

interface ToolCardToneClasses {
  /** Status word colour (pill and leading icon). */
  text: string;
  /** Leading dot fill. */
  dot: string;
  /** Left rule of the card: a neutral hairline (Porcelain has no coloured stripes). */
  accent: string;
}

const toneClasses = (kind: "up" | "degraded" | "down"): ToolCardToneClasses => ({
  text: statusKindStyles[kind].text,
  dot: statusKindStyles[kind].fill,
  accent: "bg-border",
});

/**
 * Per-tone text, dot and accent-rule classes, derived from the Porcelain
 * status tokens (`statusKindStyles`) rather than a private copy.
 */
export const toolCardToneStyles: Record<ToolCardTone, ToolCardToneClasses> = {
  ok: toneClasses("up"),
  warn: toneClasses("degraded"),
  down: toneClasses("down"),
};

/**
 * The shared card shell: Porcelain flat surface (opaque card fill, 1px border),
 * density padding, and a relative/overflow-hidden context for the left rule.
 * No gradient and no shadow.
 */
export const toolCardShell =
  "relative overflow-hidden rounded-[var(--d-card-r)] border border-border " +
  "bg-card p-[var(--d-pad)]";

/** Recessed inset look for the diff / JSON preview blocks. */
export const toolCardInset =
  "rounded-md border border-border bg-surface-inset";

/**
 * Chip shape matching the shared `StatusPill`, for the ONE chip that carries no
 * status tone: the terminal "Applied. / Declined." outcome, whose declined half
 * is a surface-inset chip outside the ok/warn/down ladder. Toned chips use
 * `StatusPill` itself.
 */
export const toolCardPill =
  "inline-flex shrink-0 items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium";
