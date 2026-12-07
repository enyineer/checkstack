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
export const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/**
 * Single source of truth for "you are here" active-state in navigation.
 *
 * A nav entry that points at a section root should highlight not only on its
 * exact path but on any child/detail route beneath it (prefix match), so the
 * sidebar rail and the shared `NavItem` agree. Pass the router's current
 * pathname and the entry's target path.
 */
export function isNavRouteActive({
  pathname,
  to,
}: {
  pathname: string;
  to: string;
}): boolean {
  return pathname === to || pathname.startsWith(`${to}/`);
}

export { stripMarkdown } from "./utils/strip-markdown";
