import type { HealthCheckStrategyDto } from "./schemas";
import { everyInterval } from "./draft-summary";

/**
 * The ONE display name of a check's type, shared by the editor's type chips,
 * its title, the check list and the runs views (final UX critique L4: the
 * chip said "Website or API" while the title and list said "HTTP or HTTPS",
 * and "TypeScript script" became "Script").
 *
 * A check whose check items start like one of its strategy's templates is
 * named after that template (the name the user picked; the strategy's own
 * templates win over preset plugins' templates that start the same way);
 * otherwise it is named after the strategy.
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
  // Several templates can start the same way (preset plugins add e.g.
  // Elasticsearch/RabbitMQ on top of HTTP's own "Website or API"). The
  // strategy's own templates come first, so the first match is the base one.
  if (matching.length > 0) return matching[0]!.label;
  // No check items yet: name it after the template only when every template
  // starts with the same collector (one shape), otherwise the strategy name.
  if (first === undefined && templates.length > 0) {
    const firsts = new Set(templates.map((template) => template.collectors[0]?.collectorId));
    if (firsts.size === 1) return templates[0]!.label;
  }
  return strategy.displayName;
}

/** The check's schedule in words: "Every minute", "Every 5 minutes", "Paused". */
export function scheduleLabel({ intervalSeconds, paused }: { intervalSeconds: number; paused?: boolean }): string {
  if (paused) return "Paused";
  const every = everyInterval(intervalSeconds);
  return every.charAt(0).toUpperCase() + every.slice(1);
}
