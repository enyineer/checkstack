import type { ChannelFilter } from "@checkstack/notification-common";

/**
 * A few words for the closed channel card, or nothing when the channel gets
 * everything.
 */
export function channelFilterSummary({ filter }: { filter: ChannelFilter }): string | undefined {
  if (filter.send === "on-call") return "On-call alerts only";
  const floor = {
    info: undefined,
    warning: "Warnings and critical only",
    critical: "Critical only",
  }[filter.minImportance];
  const recoveries = filter.includeRecoveries ? undefined : "Nothing when it is over";
  const parts = [floor, recoveries].filter((part) => part !== undefined);
  return parts.length > 0 ? parts.join(". ") : undefined;
}

export function sameChannelFilter({ a, b }: { a: ChannelFilter; b: ChannelFilter }): boolean {
  return (
    a.send === b.send &&
    a.minImportance === b.minImportance &&
    a.includeRecoveries === b.includeRecoveries
  );
}
