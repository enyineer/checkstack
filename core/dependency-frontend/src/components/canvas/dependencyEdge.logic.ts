/**
 * Pure, DOM-free helpers for coloring a dependency-map edge by its impact type.
 *
 * The whole edge (stroke) and its arrowhead marker are driven from the SAME
 * mapping here so they always read one impact color by construction. Colours
 * are Porcelain theme tokens (they follow light / dark mode) and MUST stay in
 * lock-step with the Impact legend swatches in `DependencyMapPage.tsx`
 * (`impactLegendSwatch`). These return only plain values (CSS colour strings
 * and numbers), never DOM, so they stay free of any `@checkstack/ui` runtime
 * dependency and are trivially unit-tested.
 */

import type { ImpactType } from "@checkstack/dependency-common";

/**
 * CSS colours (theme tokens) per impact type, used for BOTH the edge stroke and
 * the SVG marker fill. Must match the Impact legend swatches.
 */
export const impactStrokeColors: Record<ImpactType, string> = {
  informational: "hsl(var(--muted-foreground))",
  degraded: "hsl(var(--status-degraded))",
  critical: "hsl(var(--status-down))",
};

/**
 * Legend swatch classes per impact type: the same token as the stroke at the
 * same opacity as {@link impactStrokeOpacities}.
 */
export const impactLegendSwatch: Record<ImpactType, string> = {
  informational: "bg-muted-foreground/60",
  degraded: "bg-status-degraded/70",
  critical: "bg-status-down/80",
};

/** Base stroke widths per impact type (thicker = higher impact). */
export const impactStrokeWidths: Record<ImpactType, number> = {
  informational: 1.5,
  degraded: 2,
  critical: 2.5,
};

/**
 * Base stroke opacities per impact type. Kept in lock-step with the Impact
 * legend swatch opacities ({@link impactLegendSwatch}) so a faint informational edge keeps its lower visual weight and
 * the edges read as the legend, not just its hues.
 */
export const impactStrokeOpacities: Record<ImpactType, number> = {
  informational: 0.6,
  degraded: 0.7,
  critical: 0.8,
};

/** Colour used to highlight a selected edge, regardless of impact (selection = link). */
export const selectedEdgeStroke = "hsl(var(--link))";

/** Resolved style values for an edge (and its arrowhead) at a given state. */
export interface EdgeImpactStyle {
  stroke: string;
  strokeWidth: number;
  opacity: number;
}

/**
 * Resolve the stroke color, width, and opacity for a dependency edge. Applied
 * inline to BOTH the arrowhead marker and the edge path so the whole edge reads
 * a single impact color. Inline styles beat @xyflow/react's default
 * `.react-flow__edge-path` stroke rule, so this fully colors the line without a
 * Tailwind `!important` override.
 *
 * A selected edge switches to the selection (link) colour and gets +1 width and full
 * opacity to stand out; otherwise the opacity is graduated per impact to match
 * the legend swatches.
 */
export function edgeImpactStyle({
  impactType,
  selected,
}: {
  impactType: ImpactType;
  selected: boolean;
}): EdgeImpactStyle {
  const baseWidth = impactStrokeWidths[impactType];
  return {
    stroke: selected ? selectedEdgeStroke : impactStrokeColors[impactType],
    strokeWidth: selected ? baseWidth + 1 : baseWidth,
    opacity: selected ? 1 : impactStrokeOpacities[impactType],
  };
}
