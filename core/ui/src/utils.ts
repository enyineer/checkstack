import { clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge taught the Porcelain preset's custom scale names, so
 * `text-kpi` is merged as a font SIZE (not mistaken for a text color that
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

/** What {@link cn} takes: class names, lists of them, or `{ "name": condition }`. */
export type ClassNameValue =
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | Record<string, unknown>
  | ClassNameValue[];

/** Join class names; a later Tailwind class wins over an earlier one of its kind. */
export function cn(...inputs: ClassNameValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * A control's box grows to 44 by 44 px where the main pointer is a finger, and
 * stays as compact as it was for a mouse. A minimum size beats any `h-*`,
 * `w-*` or `size-*` next to it, so a caller's dense size never shrinks the
 * finger target. Put it on every control that stands in a row with others:
 * boxes never overlap, so a finger never hits the neighbor (Delete beside
 * Resolve). Measured in a real browser by the touch pass of
 * `bun run storybook:test`.
 */
export const touchTarget =
  "[@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11";

/** Like {@link touchTarget}, for a control that is as wide as its text or its row: height only. */
export const touchTargetHeight = "[@media(pointer:coarse)]:min-h-11";

/** An invisible 44px tall area over a control, as wide as the control. */
export const touchHitHeight =
  "relative [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:top-1/2 [@media(pointer:coarse)]:after:h-full [@media(pointer:coarse)]:after:min-h-11 [@media(pointer:coarse)]:after:-translate-y-1/2 [@media(pointer:coarse)]:after:content-['']";

/**
 * For a small control with a VISIBLE box (a border or a fill): a `sm` button, a
 * preset, a small switch. A 28px box blown up to 44px around 12px text looks
 * clumsy, so for a finger the box is 32px and the rest of the 44px is an
 * invisible area above and below it. Its margins keep that area free, so it
 * never reaches over a neighbor.
 *
 * @public Gives a small bordered or filled control of your own a finger-sized target.
 */
export const touchTargetSmall =
  `${touchHitHeight} [@media(pointer:coarse)]:my-1.5 [@media(pointer:coarse)]:min-h-8 [@media(pointer:coarse)]:min-w-11`;

/**
 * Like {@link touchTargetSmall} for a chip in a line of text: the box stays 24px.
 *
 * @public Gives a chip of your own a finger-sized target.
 */
export const touchTargetTiny =
  `${touchHitHeight} [@media(pointer:coarse)]:my-2.5 [@media(pointer:coarse)]:min-h-6 [@media(pointer:coarse)]:min-w-11`;

/**
 * An invisible 44 by 44 px area around a control that must not change its
 * looks (a switch). The area may reach over a close neighbor, so use it only
 * where the control stands alone; otherwise use {@link touchTarget}.
 *
 * @public Gives a small control of your own a finger-sized target.
 */
export const touchHitArea =
  "relative [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:left-1/2 [@media(pointer:coarse)]:after:top-1/2 [@media(pointer:coarse)]:after:size-full [@media(pointer:coarse)]:after:min-h-11 [@media(pointer:coarse)]:after:min-w-11 [@media(pointer:coarse)]:after:-translate-x-1/2 [@media(pointer:coarse)]:after:-translate-y-1/2 [@media(pointer:coarse)]:after:content-['']";

/**
 * THE look of a text link: blue AND underlined, always. Color alone does not
 * mark a link for everybody, and an underline on hover never shows on touch.
 * Never write `text-primary` (ink) or `hover:underline` on a link by hand.
 * A thicker line answers the pointer.
 */
export const linkClass =
  "text-link underline underline-offset-2 hover:decoration-2";

/**
 * The look of a text link that stands ALONE: a list entry, a table cell, "Open
 * run" at the end of a row. The same as {@link linkClass}, and with 44 by 44 px
 * for a finger. Inside a sentence use {@link linkClass}, which keeps the line
 * height. Guarded by `scripts/standalone-links.test.ts`.
 */
export const standaloneLinkClass =
  `${linkClass} inline-block [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 [@media(pointer:coarse)]:content-center`;

/**
 * The ONE height of every single-line form control (Input, Select trigger,
 * pickers, date/time fields, the color field). Controls never set their own
 * `h-*`: a two-column row only lines up when every control is the same height.
 * Guarded by `components/controlHeight.test.tsx`.
 *
 * @public Gives a form control of your own the height the kit's controls share.
 */
export const controlHeight = `h-8 ${touchTargetHeight}`;

/** The dense variant (`controlSize="sm"`): toolbars, filter bars, table cells. */
export const controlHeightSm = `h-7 ${touchTargetHeight}`;

export type ControlSize = "sm" | "md";

/** The height class for a control size; the only place a control height is chosen. */
export function controlHeightFor({ size }: { size?: ControlSize }): string {
  return size === "sm" ? controlHeightSm : controlHeight;
}

/**
 * The one focus treatment for interactive primitives: a 2px cobalt ring
 * offset from the page (`--ring` is the cobalt `--link`).
 */
export const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export { stripMarkdown } from "./utils/strip-markdown";
