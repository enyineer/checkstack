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
