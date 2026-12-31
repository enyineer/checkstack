/** "5 minutes ago" for a timestamp, "just now" when it is missing or in the future. */
export function describeSince({
  timestamp,
  now,
}: {
  timestamp: string | undefined;
  now: Date;
}): string {
  const started = timestamp ? Date.parse(timestamp) : Number.NaN;
  if (Number.isNaN(started)) return "just now";
  const minutes = Math.floor((now.getTime() - started) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60)
    return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
