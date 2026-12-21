import { unknownDefinitionLabel } from "@checkstack/frontend-api";
import type { ListDeliveryAttemptsInput } from "@checkstack/notification-common";
import { formatDuration } from "@checkstack/common";

export const ATTEMPT_PAGE_SIZE = 25;

export type AttemptStatusFilter = "all" | "success" | "failure";

export type AttemptRangeFilter = "all" | "24h" | "7d" | "30d";

export interface AttemptFilters {
  /** `all` or a strategy qualified id. */
  channel: string;
  status: AttemptStatusFilter;
  range: AttemptRangeFilter;
}

export const DEFAULT_ATTEMPT_FILTERS: AttemptFilters = {
  channel: "all",
  status: "all",
  range: "all",
};

export const RANGE_LABEL: Record<AttemptRangeFilter, string> = {
  all: "Any time",
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
};

const RANGE_MS: Record<Exclude<AttemptRangeFilter, "all">, number> = {
  "24h": 24 * 3_600_000,
  "7d": 7 * 24 * 3_600_000,
  "30d": 30 * 24 * 3_600_000,
};

export function hasActiveFilters({
  filters,
}: {
  filters: AttemptFilters;
}): boolean {
  return (
    filters.channel !== "all" ||
    filters.status !== "all" ||
    filters.range !== "all"
  );
}

/**
 * The query input for one page. `from` is derived from `now` which the caller
 * fixes (per filter change), so paging through results does not shift the
 * window under the user.
 */
export function buildAttemptsQuery({
  filters,
  page,
  now,
}: {
  filters: AttemptFilters;
  page: number;
  now: Date;
}): ListDeliveryAttemptsInput {
  return {
    limit: ATTEMPT_PAGE_SIZE,
    offset: page * ATTEMPT_PAGE_SIZE,
    ...(filters.channel === "all"
      ? {}
      : { strategyQualifiedId: filters.channel }),
    ...(filters.status === "all" ? {} : { status: filters.status }),
    ...(filters.range === "all"
      ? {}
      : { from: new Date(now.getTime() - RANGE_MS[filters.range]) }),
  };
}

/** Empty-state copy: distinguishes "nothing yet" from "nothing matches". */
export function emptyStateCopy({
  filters,
}: {
  filters: AttemptFilters;
}): { title: string; description: string } {
  return hasActiveFilters({ filters })
    ? {
        title: "No attempts match these filters",
        description: "Widen the time range or clear a filter to see more.",
      }
    : {
        title: "No delivery attempts yet",
        description:
          "Once notifications are dispatched via an external channel, each attempt will appear here.",
      };
}

/**
 * Map a strategy's qualified id (`notification-smtp.smtp`) to its display
 * name ("Email (SMTP)"). An id with no registered strategy (a removed
 * plugin) is "Unknown channel": a raw id is never the label.
 */
export function buildChannelNameLookup({
  strategies,
}: {
  strategies: ReadonlyArray<{ qualifiedId: string; displayName: string }>;
}): (qualifiedId: string) => string {
  const names = new Map(
    strategies.map((strategy) => [strategy.qualifiedId, strategy.displayName]),
  );
  return (qualifiedId) =>
    names.get(qualifiedId) ?? unknownDefinitionLabel({ noun: "channel" });
}

/** How long a delivery took: milliseconds under a second, seconds above ("5.0 s"). */
export function formatAttemptDuration({ durationMs }: { durationMs: number }): string {
  return formatDuration({ ms: durationMs, fractional: true });
}
