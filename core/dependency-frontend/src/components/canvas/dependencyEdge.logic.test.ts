import { describe, expect, test } from "bun:test";
import type { ImpactType } from "@checkstack/dependency-common";
import {
  edgeImpactStyle,
  impactLegendSwatch,
  impactStrokeColors,
  impactStrokeOpacities,
  impactStrokeWidths,
  selectedEdgeStroke,
} from "./dependencyEdge.logic";

const impactTypes: ImpactType[] = ["informational", "degraded", "critical"];

describe("impactStrokeColors", () => {
  test("uses Porcelain tokens, never hex or palette colours", () => {
    expect(impactStrokeColors.informational).toBe("hsl(var(--muted-foreground))");
    expect(impactStrokeColors.degraded).toBe("hsl(var(--status-degraded))");
    expect(impactStrokeColors.critical).toBe("hsl(var(--status-down))");
  });

  test("matches the legend swatch token and opacity", () => {
    for (const impactType of impactTypes) {
      const token = impactStrokeColors[impactType].replace(/^hsl\(var\(--(.*)\)\)$/, "$1");
      const opacity = Math.round(impactStrokeOpacities[impactType] * 100);
      expect(impactLegendSwatch[impactType]).toBe(`bg-${token}/${opacity}`);
    }
  });
});

describe("edgeImpactStyle (unselected)", () => {
  test("returns the exact impact hex per type", () => {
    for (const impactType of impactTypes) {
      expect(edgeImpactStyle({ impactType, selected: false }).stroke).toBe(
        impactStrokeColors[impactType],
      );
    }
  });

  test("uses the per-impact base stroke width", () => {
    for (const impactType of impactTypes) {
      expect(edgeImpactStyle({ impactType, selected: false }).strokeWidth).toBe(
        impactStrokeWidths[impactType],
      );
    }
  });

  test("stroke width increases with impact severity", () => {
    const informational = edgeImpactStyle({
      impactType: "informational",
      selected: false,
    }).strokeWidth;
    const degraded = edgeImpactStyle({
      impactType: "degraded",
      selected: false,
    }).strokeWidth;
    const critical = edgeImpactStyle({
      impactType: "critical",
      selected: false,
    }).strokeWidth;
    expect(informational).toBeLessThan(degraded);
    expect(degraded).toBeLessThan(critical);
  });

  test("uses the per-impact opacity graduated to match the legend swatches", () => {
    for (const impactType of impactTypes) {
      expect(edgeImpactStyle({ impactType, selected: false }).opacity).toBe(
        impactStrokeOpacities[impactType],
      );
    }
  });

  test("opacity increases with impact severity (informational is faintest)", () => {
    const informational = edgeImpactStyle({
      impactType: "informational",
      selected: false,
    }).opacity;
    const degraded = edgeImpactStyle({
      impactType: "degraded",
      selected: false,
    }).opacity;
    const critical = edgeImpactStyle({
      impactType: "critical",
      selected: false,
    }).opacity;
    expect(informational).toBeLessThan(degraded);
    expect(degraded).toBeLessThan(critical);
  });
});

describe("edgeImpactStyle (selected)", () => {
  test("uses the selection (link) colour regardless of impact", () => {
    expect(selectedEdgeStroke).toBe("hsl(var(--link))");
    for (const impactType of impactTypes) {
      expect(edgeImpactStyle({ impactType, selected: true }).stroke).toBe(
        selectedEdgeStroke,
      );
    }
  });

  test("adds +1 to the base stroke width", () => {
    for (const impactType of impactTypes) {
      expect(edgeImpactStyle({ impactType, selected: true }).strokeWidth).toBe(
        impactStrokeWidths[impactType] + 1,
      );
    }
  });

  test("opacity is 1", () => {
    for (const impactType of impactTypes) {
      expect(edgeImpactStyle({ impactType, selected: true }).opacity).toBe(1);
    }
  });
});
