import type { SeverityBand } from "@checkstack/logstream-common";
import type { ImportantEventType } from "@checkstack/logstream-common";
import type { StatusOrNeutral } from "@checkstack/common";
import {
  Bug,
  CircleExclamationPoint,
  Info,
  OctagonExclamationPoint,
  Sparkles,
  TrendingUp,
  TriangleExclamationPoint,
  Volume2,
  VolumeX,
  Waypoints,
  type LucideIcon,
} from "lucide-react";

/** How a log severity band is coloured (log levels are not a status; `info` keeps its own hue). */
export type SeverityBandTone = "error" | "warn" | "info" | "neutral";

/**
 * Map a severity band to its colour tone. Pure and unit-tested so the viewer
 * and patterns table colour severity the same way.
 *
 * - `fatal` / `error` -> `error`
 * - `warn` -> `warn`
 * - `info` -> `info`
 * - `debug` / `trace` -> `neutral`
 */
export function severityBandToTone(band: SeverityBand): SeverityBandTone {
  switch (band) {
    case "fatal":
    case "error": {
      return "error";
    }
    case "warn": {
      return "warn";
    }
    case "info": {
      return "info";
    }
    case "debug":
    case "trace": {
      return "neutral";
    }
  }
}

/** A lucide icon per severity band, for the severity `StatusBadge`. */
export function severityBandIcon(band: SeverityBand): LucideIcon {
  switch (band) {
    case "fatal": {
      return OctagonExclamationPoint;
    }
    case "error": {
      return CircleExclamationPoint;
    }
    case "warn": {
      return TriangleExclamationPoint;
    }
    case "info": {
      return Info;
    }
    case "debug":
    case "trace": {
      return Bug;
    }
  }
}

/** Human label for a band (capitalised), for badges and legends. */
export function severityBandLabel(band: SeverityBand): string {
  return band.charAt(0).toUpperCase() + band.slice(1);
}

/**
 * Map the `StatusUpdateTimeline`'s status tone to the `StackTone` used by the
 * severity `StackedTimeline` (`ok | warn | down | unknown`). Severity bands
 * fold into three visual stacks so the chart stays legible.
 */
export function severityBandToStackTone(
  band: SeverityBand,
): "ok" | "warn" | "down" | "unknown" {
  switch (band) {
    case "fatal":
    case "error": {
      return "down";
    }
    case "warn": {
      return "warn";
    }
    case "info": {
      return "ok";
    }
    case "debug":
    case "trace": {
      return "unknown";
    }
  }
}

export interface ImportantEventVisual {
  icon: LucideIcon;
  status: StatusOrNeutral;
  label: string;
}

/**
 * Icon + status + label for an important-event type, so the viewer's timeline
 * renders each event kind with a consistent, type-specific glyph.
 */
export function importantEventVisual(
  type: ImportantEventType,
): ImportantEventVisual {
  switch (type) {
    case "new_pattern": {
      return { icon: Sparkles, status: "neutral", label: "New pattern" };
    }
    case "spike": {
      return { icon: TrendingUp, status: "down", label: "Error spike" };
    }
    case "silence": {
      return { icon: VolumeX, status: "degraded", label: "Stream silent" };
    }
    case "silence_recovered": {
      return { icon: Volume2, status: "up", label: "Stream recovered" };
    }
    case "threshold": {
      return { icon: Waypoints, status: "degraded", label: "Threshold" };
    }
  }
}
