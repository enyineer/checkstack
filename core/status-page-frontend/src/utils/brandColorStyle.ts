import {
  contrastRatio,
  hexToHslTriple,
  hslTripleToHex,
  porcelainCssVariables,
} from "@checkstack/ui";

/**
 * Per-page brand color for a public status page.
 *
 * Porcelain keeps `--primary` as ink (the one filled button), so a brand color
 * must never repaint it. The brand color is the page's LINK color: it
 * overrides `--link` (links, selection controls) and `--ring` (the focus ring,
 * which is the link color by design). Status colors are never touched, so a
 * brand can never make "down" look like "up".
 *
 * The visitor decides between light and dark, the owner picked ONE color. So the
 * color is made darker or lighter until a link in it can be read on that theme
 * (WCAG AA, 4.5:1); hue and saturation stay the brand's.
 */
export function brandColorStyle({
  brandColorHsl,
  theme,
}: {
  brandColorHsl?: string;
  theme: "light" | "dark";
}): Record<string, string> {
  if (!brandColorHsl) return {};
  const color = readableOn({ hsl: brandColorHsl, theme });
  return { "--link": color, "--ring": color };
}

const READABLE_RATIO = 4.5;

function readableOn({
  hsl,
  theme,
}: {
  hsl: string;
  theme: "light" | "dark";
}): string {
  const match = /^(\d+) (\d+)% (\d+)%$/.exec(hsl);
  if (!match) return hsl;
  const [, hue, saturation, lightness] = match;
  // The page and the cards on it: the color has to work on both.
  const backgrounds = porcelainCssVariables({ theme }).flatMap(({ name, value }) =>
    (name === "ground" || name === "surface") && value.kind === "color" ? [value.hex] : [],
  );
  const step = theme === "light" ? -1 : 1;
  for (let l = Number(lightness); l >= 0 && l <= 100; l += step) {
    const triple = `${hue} ${saturation}% ${l}%`;
    const fg = hslTripleToHex({ triple });
    if (backgrounds.every((bg) => contrastRatio({ fg, bg }) >= READABLE_RATIO)) {
      return triple;
    }
  }
  return hsl;
}

const HEX = /^#?([0-9a-f]{6})$/i;

/**
 * A typed or picked `#RRGGBB` as the stored brand color: an integer HSL
 * triple ("226 63% 38%", the theme schema's format). `undefined` while the
 * text is not a full hex color yet. Pure (UX critic M8: the builder asked
 * for raw HSL).
 */
export function brandHslFromHex({ hex }: { hex: string }): string | undefined {
  const match = HEX.exec(hex.trim());
  if (!match) return undefined;
  const parts = hexToHslTriple({ hex: `#${match[1]}` })
    .replaceAll("%", "")
    .split(" ")
    .map((part) => Math.round(Number(part)));
  const [h = 0, sat = 0, l = 0] = parts;
  return `${h % 360} ${sat}% ${l}%`;
}

/** The stored HSL triple as `#RRGGBB` for the picker; "" when unset or invalid. Pure. */
export function brandHexFromHsl({ hsl }: { hsl: string }): string {
  if (!hsl) return "";
  try {
    return hslTripleToHex({ triple: hsl }).toLowerCase();
  } catch {
    return "";
  }
}
