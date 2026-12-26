import type { ImpactType } from "@checkstack/dependency-common";

/**
 * Which side of an edge a neighbor sits on, relative to the system whose detail
 * page is being viewed.
 * - `depends-on`: the neighbor is UPSTREAM (this system depends on it), so the
 *   neighbor's failure propagates INTO this system.
 * - `depended-on-by`: the neighbor is DOWNSTREAM (it depends on this system),
 *   so THIS system's failure propagates OUT to the neighbor.
 */
export type DependencyDirection = "depends-on" | "depended-on-by";

/** Severity tone driving the impact chip's color. */
export type ImpactTone = "critical" | "degraded" | "informational";

export interface DependencyImpactPresentation {
  /**
   * Short chip label, framed as an impact CLASSIFICATION of the edge - never a
   * live health status. Reads as "what this dependency does to the system",
   * distinct from the neighbor's own health dot.
   */
  label: string;
  /** Full, direction-aware consequence sentence for the chip's tooltip. */
  description: string;
  /** Severity tone. */
  tone: ImpactTone;
}

/**
 * Present a dependency edge's `impactType` as an impact descriptor rather than a
 * status. The label says what a failure does ("On failure: stops working") and the description
 * spells out the concrete, directional consequence using the two system names,
 * so it can never be misread as "this dependency is down/degraded right now".
 *
 * `upstream` is the system whose failure is the CAUSE; `downstream` is the one
 * that suffers the EFFECT. These flip with `direction`.
 */
export function presentDependencyImpact({
  impactType,
  direction,
  systemName,
  neighborName,
}: {
  impactType: ImpactType;
  direction: DependencyDirection;
  systemName: string;
  neighborName: string;
}): DependencyImpactPresentation {
  const upstream = direction === "depends-on" ? neighborName : systemName;
  const downstream = direction === "depends-on" ? systemName : neighborName;

  switch (impactType) {
    case "critical": {
      return {
        label: "On failure: stops working",
        tone: "critical",
        description: `When ${upstream} is down, ${downstream} counts as down too.`,
      };
    }
    case "degraded": {
      return {
        label: "On failure: works worse",
        tone: "degraded",
        description: `While ${upstream} has a problem, ${downstream} counts as degraded.`,
      };
    }
    case "informational": {
      return {
        label: "Only for information",
        tone: "informational",
        description: `Problems of ${upstream} do not change the status of ${downstream}.`,
      };
    }
  }
}
