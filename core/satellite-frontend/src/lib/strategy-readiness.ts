import { unknownDefinitionLabel } from "@checkstack/frontend-api";
import { readinessText, type Satellite } from "@checkstack/satellite-common";

/** One check type a satellite reported it cannot run. */
export interface UnreadyStrategy {
  id: string;
  /** The check type's display name; "Unknown check type" when the satellite sent none (never the id). */
  label: string;
  /** Why, seen from here: it names the satellite, and what to do when that is known. */
  reason: string;
}

/**
 * The check types a satellite reported it CANNOT run (for example Browser on a
 * host without Chromium), ordered by label. A satellite that never reported
 * (an older one) yields none: unknown is not "cannot run".
 *
 * The satellite's own `reason` is written about itself ("here"), so it is never
 * shown; the sentence is built from its code.
 */
export function unreadyStrategies({
  satellite,
}: {
  satellite: Pick<Satellite, "name" | "strategyReadiness">;
}): UnreadyStrategy[] {
  const unready: UnreadyStrategy[] = [];
  for (const [id, verdict] of Object.entries(satellite.strategyReadiness)) {
    if (verdict.ready) continue;
    const why = readinessText({ location: satellite.name, verdict });
    unready.push({
      id,
      label: verdict.label ?? unknownDefinitionLabel({ noun: "check type" }),
      reason:
        verdict.code === "missing" && verdict.needs === "browser"
          ? `${why} Start it from the image with a browser.`
          : why,
    });
  }
  return unready.toSorted((a, b) => a.label.localeCompare(b.label));
}
