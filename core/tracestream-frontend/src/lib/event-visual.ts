import type { ImportantEventType } from "@checkstack/tracestream-common";
import type { StatusOrNeutral } from "@checkstack/common";
import {
  Gauge,
  Layers,
  Network,
  Route,
  TrendingUp,
  Volume2,
  VolumeX,
  type LucideIcon,
} from "lucide-react";

export interface ImportantEventVisual {
  icon: LucideIcon;
  status: StatusOrNeutral;
  label: string;
}

/**
 * Icon + status + label for a trace-stream important-event type, so the viewer's
 * timeline renders each event kind with a consistent, type-specific glyph. Pure
 * and unit-tested so a new event type can never silently render with no visual.
 * The exhaustive switch (no default) makes an unhandled type a typecheck error.
 */
export function importantEventVisual(
  type: ImportantEventType,
): ImportantEventVisual {
  switch (type) {
    case "silence": {
      return { icon: VolumeX, status: "degraded", label: "Stream silent" };
    }
    case "silence_recovered": {
      return { icon: Volume2, status: "up", label: "Stream recovered" };
    }
    case "rate_limited": {
      return { icon: Gauge, status: "degraded", label: "Too many steps at once" };
    }
    case "span_cap_exceeded": {
      return { icon: Layers, status: "degraded", label: "Too many steps in a trace" };
    }
    case "span_bytes_exceeded": {
      return { icon: Layers, status: "degraded", label: "Step too large" };
    }
    case "service_cap_exceeded": {
      return { icon: Network, status: "degraded", label: "Too many services" };
    }
    case "operation_cap_exceeded": {
      return { icon: Route, status: "degraded", label: "Too many operations" };
    }
    case "error_spike": {
      return { icon: TrendingUp, status: "down", label: "Error spike" };
    }
  }
}
