import type { StatusKind } from "@checkstack/common";
import { porcelainTokens } from "../tokens/porcelain";
import { GLYPH_VIEWBOX, glyphBody } from "./status/StatusGlyph.logic";

/** The mark's design grid. */
export const APP_MARK_VIEWBOX = 24;

/**
 * The check notched out of the ink square: a polyline stroked in the
 * contrast colour, so it reads as a cut, not a drawn tick.
 */
export const APP_MARK_CHECK_POINTS = "6.5,12.5 10.5,16.5 17.5,8";
export const APP_MARK_CHECK_STROKE = 3;

/** Statuses that change the mark (the others show the plain mark). */
export function appMarkShowsStatus(
  status: StatusKind | undefined,
): status is "degraded" | "down" | "maintenance" {
  return status === "degraded" || status === "down" || status === "maintenance";
}

const STATUS_HEX: Record<"degraded" | "down" | "maintenance", (theme: "light" | "dark") => string> = {
  degraded: (t) => porcelainTokens[t].degraded,
  down: (t) => porcelainTokens[t].down,
  maintenance: (t) => porcelainTokens[t].maintenance,
};

/**
 * The mark as a standalone SVG string (favicon). With a problem status the
 * corner carries that status's glyph on a surface-coloured backing square, so
 * a background tab shows "something is down" by shape, not only colour.
 * Favicons cannot read CSS variables, so the literal light-theme hexes from
 * `porcelainTokens` are used.
 */
export function appMarkSvg({
  status,
  theme = "light",
}: {
  status?: StatusKind;
  theme?: "light" | "dark";
} = {}): string {
  const palette = porcelainTokens[theme];
  const square = `<rect x="0" y="0" width="${APP_MARK_VIEWBOX}" height="${APP_MARK_VIEWBOX}" fill="${palette.ink}"/>`;
  const check = `<polyline points="${APP_MARK_CHECK_POINTS}" fill="none" stroke="${palette.inkContrast}" stroke-width="${APP_MARK_CHECK_STROKE}" stroke-linecap="square"/>`;
  let badge = "";
  if (appMarkShowsStatus(status)) {
    const color = STATUS_HEX[status](theme);
    badge =
      `<rect x="11" y="11" width="13" height="13" fill="${palette.surface}"/>` +
      `<svg x="12" y="12" width="12" height="12" viewBox="0 0 ${GLYPH_VIEWBOX} ${GLYPH_VIEWBOX}">${glyphBody({ status, color })}</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 ${APP_MARK_VIEWBOX} ${APP_MARK_VIEWBOX}">${square}${check}${badge}</svg>`;
}

/** `appMarkSvg` as a data URI for `<link rel="icon">`. */
export function appMarkDataUri({
  status,
  theme,
}: {
  status?: StatusKind;
  theme?: "light" | "dark";
} = {}): string {
  return `data:image/svg+xml,${encodeURIComponent(appMarkSvg({ status, theme }))}`;
}
