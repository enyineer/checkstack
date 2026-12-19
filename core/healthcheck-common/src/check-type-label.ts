import type { HealthCheckStrategyDto } from "./schemas";
import { everyInterval } from "./draft-summary";

/**
 * The ONE display name of a check's type, shared by the editor's type chips,
 * its title, the check list and the runs views (final UX critique L4: the
 * chip said "Website or API" while the title and list said "HTTP or HTTPS",
 * and "TypeScript script" became "Script").
 *
 * A check whose check items start like one of its strategy's templates is
 * named after that template (the name the user picked); otherwise it is
 * named after the strategy.
 */
export function checkTypeLabel({
  strategy,
  collectorIds,
}: {
  strategy: Pick<HealthCheckStrategyDto, "displayName" | "templates"> | undefined;
  /** The check's check items, in order, by fully-qualified collector id. */
  collectorIds: ReadonlyArray<string>;
}): string | undefined {
  if (!strategy) return undefined;
  const templates = strategy.templates ?? [];
  const first = collectorIds[0];
  const matching =
    first === undefined
      ? templates.filter((template) => template.collectors.length === 0)
      : templates.filter((template) => template.collectors[0]?.collectorId === first);
  // Ambiguous (two templates start the same way): the strategy name is the honest one.
  if (matching.length === 1) return matching[0]!.label;
  if (templates.length === 1 && first === undefined) return templates[0]!.label;
  return strategy.displayName;
}

/** The check's schedule in words: "Every minute", "Every 5 minutes", "Paused". */
export function scheduleLabel({ intervalSeconds, paused }: { intervalSeconds: number; paused?: boolean }): string {
  if (paused) return "Paused";
  const every = everyInterval(intervalSeconds);
  return every.charAt(0).toUpperCase() + every.slice(1);
}
