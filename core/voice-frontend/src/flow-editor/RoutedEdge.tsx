import React from "react";
import { BaseEdge, type Edge, type EdgeProps } from "@xyflow/react";
import { roundedPath, trimEnd, type Point } from "./edge-routing";

/** What the canvas hands each edge: the routed corners and how to draw them. */
export interface RoutedEdgeData extends Record<string, unknown> {
  points: Point[];
  /** The edge doubles back to an earlier card: drawn dashed. */
  loopBack: boolean;
  /** This edge is hovered or selected. */
  active: boolean;
  /** Another edge is hovered or selected: this one steps back. */
  dimmed: boolean;
  /** The edge touches the selected node. */
  related: boolean;
}

export type RoutedEdgeType = Edge<RoutedEdgeData, "routed">;

const BEND_RADIUS = 7;
/** The arrow stops this far before the card edge: just outside the input port. */
const ARROW_GAP = 9;
const ARROW = "M0,0 L10,5 L0,10 L2.5,5 Z";

/** Colours of an edge in each state: all Porcelain tokens, so both themes follow. */
export function edgeStroke({
  active,
  related,
  dimmed,
}: {
  active: boolean;
  related: boolean;
  dimmed: boolean;
}): { color: string; width: number; opacity: number } {
  if (active) return { color: "hsl(var(--link))", width: 2.5, opacity: 1 };
  if (related)
    return { color: "hsl(var(--foreground))", width: 2, opacity: 0.85 };
  return {
    color: "hsl(var(--muted-foreground))",
    width: 1.5,
    opacity: dimmed ? 0.25 : 0.75,
  };
}

/**
 * One call-flow connection, drawn along the route the canvas computed: right
 * angles with rounded bends, an arrowhead at the input, dashed when it loops
 * back. A wide invisible stroke makes it easy to hover and click.
 */
export function RoutedEdge({
  id,
  data,
  selected,
  sourceX,
  sourceY,
  targetX,
  targetY,
}: EdgeProps<RoutedEdgeType>): React.ReactElement {
  const markerId = `flow-arrow-${React.useId().replaceAll(/[^\dA-Za-z]/g, "")}`;
  const points =
    data?.points && data.points.length > 1
      ? data.points
      : [
          { x: sourceX, y: sourceY },
          { x: targetX, y: targetY },
        ];
  const stroke = edgeStroke({
    active: (data?.active ?? false) || Boolean(selected),
    related: data?.related ?? false,
    dimmed: data?.dimmed ?? false,
  });
  const path = roundedPath({
    points: trimEnd({ points, by: ARROW_GAP }),
    radius: BEND_RADIUS,
  });
  return (
    <>
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 10 10"
          markerWidth="10"
          markerHeight="10"
          refX="9"
          refY="5"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d={ARROW} fill={stroke.color} fillOpacity={stroke.opacity} />
        </marker>
      </defs>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={16}
        markerEnd={`url(#${markerId})`}
        style={{
          stroke: stroke.color,
          strokeWidth: stroke.width,
          strokeOpacity: stroke.opacity,
          strokeDasharray: data?.loopBack ? "6 4" : undefined,
          strokeLinecap: "round",
          fill: "none",
        }}
      />
    </>
  );
}
