import type { StatusKind } from "@checkstack/common";

/**
 * Pure geometry for the six Porcelain status glyphs. One description feeds
 * both the React `<StatusGlyph>` and the string renderer used for the live
 * favicon, so the two can never drift apart.
 *
 * Shapes (12 x 12 design grid, radius 0):
 * - up: filled square
 * - degraded: outlined square, lower half filled
 * - down: filled diamond (a rotated square)
 * - maintenance: outlined square with diagonal hatching
 * - nodata: dashed outline
 * - paused: two vertical bars
 */
export const GLYPH_VIEWBOX = 12;

export type GlyphPart =
  | { kind: "rect"; x: number; y: number; w: number; h: number; fill: boolean; dashed?: boolean }
  | { kind: "polygon"; points: ReadonlyArray<readonly [number, number]> }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number };

const OUTLINE = { x: 1.5, y: 1.5, w: 9, h: 9 } as const;

/** Diagonal hatch segments, pre-clipped to the 1..11 square. */
const HATCH_LINES: ReadonlyArray<GlyphPart> = [
  { kind: "line", x1: 1.5, y1: 4.5, x2: 4.5, y2: 1.5 },
  { kind: "line", x1: 1.5, y1: 8.5, x2: 8.5, y2: 1.5 },
  { kind: "line", x1: 3.5, y1: 10.5, x2: 10.5, y2: 3.5 },
  { kind: "line", x1: 7.5, y1: 10.5, x2: 10.5, y2: 7.5 },
];

export const GLYPH_PARTS: Record<StatusKind, ReadonlyArray<GlyphPart>> = {
  up: [{ kind: "rect", x: 1, y: 1, w: 10, h: 10, fill: true }],
  degraded: [
    { kind: "rect", ...OUTLINE, fill: false },
    { kind: "rect", x: 1, y: 6, w: 10, h: 5, fill: true },
  ],
  down: [
    {
      kind: "polygon",
      points: [
        [6, 0.5],
        [11.5, 6],
        [6, 11.5],
        [0.5, 6],
      ],
    },
  ],
  maintenance: [{ kind: "rect", ...OUTLINE, fill: false }, ...HATCH_LINES],
  nodata: [{ kind: "rect", ...OUTLINE, fill: false, dashed: true }],
  paused: [
    { kind: "rect", x: 2, y: 1, w: 3, h: 10, fill: true },
    { kind: "rect", x: 7, y: 1, w: 3, h: 10, fill: true },
  ],
};

/** Stroke width (in the 12-unit grid) for outlines, hatching and dashes. */
export const GLYPH_STROKE = 1.25;
export const GLYPH_DASH = "2 1.5";

/**
 * The CSS colour each glyph is painted in. `paused` is deliberately
 * uncoloured (muted ink): a paused check is a choice, not a health state.
 */
export const GLYPH_COLOR_VAR: Record<StatusKind, string> = {
  up: "--status-up",
  degraded: "--status-degraded",
  down: "--status-down",
  maintenance: "--status-maintenance",
  nodata: "--status-nodata",
  paused: "--muted-ink",
};

function partToSvg({ part, color }: { part: GlyphPart; color: string }): string {
  switch (part.kind) {
    case "rect": {
      const paint = part.fill
        ? `fill="${color}"`
        : `fill="none" stroke="${color}" stroke-width="${GLYPH_STROKE}"${
            part.dashed ? ` stroke-dasharray="${GLYPH_DASH}"` : ""
          }`;
      return `<rect x="${part.x}" y="${part.y}" width="${part.w}" height="${part.h}" ${paint}/>`;
    }
    case "polygon": {
      const pts = part.points.map(([x, y]) => `${x},${y}`).join(" ");
      return `<polygon points="${pts}" fill="${color}"/>`;
    }
    case "line": {
      return `<line x1="${part.x1}" y1="${part.y1}" x2="${part.x2}" y2="${part.y2}" stroke="${color}" stroke-width="${GLYPH_STROKE}"/>`;
    }
  }
}

/**
 * Render a status glyph as a standalone SVG string (for favicons and other
 * places a React tree cannot reach). Favicons cannot resolve CSS variables,
 * so the caller passes a literal colour (e.g. a hex from `porcelainTokens`).
 *
 * @public Draws a status glyph where React cannot render, such as an image.
 */
export function statusGlyphSvg({
  status,
  size = 16,
  color,
  background,
}: {
  status: StatusKind;
  size?: number;
  color: string;
  /** Optional opaque square behind the glyph (keeps it legible on any tab bar). */
  background?: string;
}): string {
  const bg = background
    ? `<rect x="0" y="0" width="${GLYPH_VIEWBOX}" height="${GLYPH_VIEWBOX}" fill="${background}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${GLYPH_VIEWBOX} ${GLYPH_VIEWBOX}">${bg}${glyphBody({ status, color })}</svg>`;
}

/** The glyph's shapes as SVG markup in the 12-unit grid (no wrapper). */
export function glyphBody({
  status,
  color,
}: {
  status: StatusKind;
  color: string;
}): string {
  return GLYPH_PARTS[status].map((part) => partToSvg({ part, color })).join("");
}
