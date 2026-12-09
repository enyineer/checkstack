import * as React from "react";
import { cn } from "../utils";

/**
 * The canonical elevated surface for cards on the system detail / overview page
 * and the plugin cards contributed into its extension slots (Logs / Metrics /
 * Traces, health, dependency, SLO, incident, anomaly, maintenance).
 *
 * This chrome was hand-rolled as a copy-pasted className (and a per-file
 * `PANEL_SHADOW` constant) in every one of those cards, and it drifted: the
 * telemetry `LinkedStreamsCard` regressed to a flat `bg-card` with a
 * hairline-only shadow, so the Logs/Metrics/Traces cards rendered visibly
 * flatter than their siblings on the same page. Extracting the surface here
 * makes that class of drift impossible - every card renders identical chrome -
 * and gives the `checkstack/no-inline-detail-card-chrome` ESLint rule a single
 * sanctioned home to point authors at.
 *
 * Porcelain: `detailCardSurface` is a FLAT card - the detail-page radius
 * token (`--d-card-r`), a 1px border and the opaque card surface. No gradient,
 * no shadow (borders, not shadows). It carries its OWN opaque
 * background because the detail page paints a grid backdrop that a transparent
 * box would let bleed through (see the "opaque surfaces" code-style rule).
 */
export const detailCardSurface =
  "rounded-[var(--d-card-r)] border border-border bg-card";

export type DetailCardProps = React.HTMLAttributes<HTMLDivElement>;

/**
 * Drop-in container for a system-overview detail card. Prefer this over
 * hand-rolling the `detailCardSurface` className so the surface stays
 * single-sourced. Extra layout (padding, `overflow-hidden`, a status-tinted
 * `border-*` override, `relative`, transitions) is passed via `className` and
 * merged with `twMerge`, so overrides win as expected.
 */
export const DetailCard = ({ className, ...props }: DetailCardProps) => (
  <div className={cn(detailCardSurface, className)} {...props} />
);
