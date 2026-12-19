import { hexToHslTriple, hslTripleToHex } from "@checkstack/ui";

/**
 * Per-page brand colour for a public status page.
 *
 * Porcelain keeps `--primary` as ink (the one filled button), so a brand colour
 * must never repaint it. The brand colour is the page's LINK colour: it
 * overrides `--link` (links, selection controls) and `--ring` (the focus ring,
 * which is the link colour by design). Status colours are never touched, so a
 * brand can never make "down" look like "up".
 */
export function brandColorStyle({
  brandColorHsl,
}: {
  brandColorHsl?: string;
}): Record<string, string> {
  if (!brandColorHsl) return {};
  return { "--link": brandColorHsl, "--ring": brandColorHsl };
}

const HEX = /^#?([0-9a-f]{6})$/i;

/**
 * A typed or picked `#RRGGBB` as the stored brand colour: an integer HSL
 * triple ("226 63% 38%", the theme schema's format). `undefined` while the
 * text is not a full hex colour yet. Pure (UX critic M8: the builder asked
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
