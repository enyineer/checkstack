import type { LinkedStreamStatus } from "@checkstack/telemetry-common";

/** Streams in which something stood out in the last 24 hours. */
export function conspicuousStreamIds({
  statuses,
}: {
  statuses: readonly LinkedStreamStatus[];
}): Set<string> {
  return new Set(
    statuses.filter((item) => item.lastImportantEvent !== null).map((item) => item.id),
  );
}

/**
 * The closed card in one line: how many streams, and how they have been.
 * `conspicuous` is undefined while that is unknown; then only the number
 * shows, never an all-clear.
 */
export function linkedStreamsSummary({
  streams,
  conspicuous,
}: {
  streams: readonly { id: string }[];
  conspicuous: ReadonlySet<string> | undefined;
}): string {
  if (!conspicuous) return String(streams.length);
  const unusual = streams.filter((stream) => conspicuous.has(stream.id)).length;
  return unusual === 0
    ? `${streams.length}, nothing unusual in the last 24 hours`
    : `${streams.length}, ${unusual} unusual in the last 24 hours`;
}
