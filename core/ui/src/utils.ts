import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge taught the Porcelain preset's custom scale names, so
 * `text-kpi` is merged as a font SIZE (not mistaken for a text colour that
 * would evict `text-ink`), and `shadow-float` as a shadow.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["kpi", "wall"] }],
      shadow: [{ shadow: ["float"] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * The one focus treatment for interactive primitives: a 2px cobalt ring
 * offset from the page (`--ring` is the cobalt `--link`).
 */
/**
 * The ONE height of every single-line form control (Input, Select trigger,
 * pickers, date/time fields, the color field). Controls never set their own
 * `h-*`: a two-column row only lines up when every control is the same height.
 * Guarded by `components/controlHeight.test.tsx`.
 */
export const controlHeight = "h-8";

/** The dense variant (`controlSize="sm"`): toolbars, filter bars, table cells. */
export const controlHeightSm = "h-7";

export type ControlSize = "default" | "sm";

/** The height class for a control size; the only place a control height is chosen. */
export function controlHeightFor({ size }: { size?: ControlSize }): string {
  return size === "sm" ? controlHeightSm : controlHeight;
}

export const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export { stripMarkdown } from "./utils/strip-markdown";
