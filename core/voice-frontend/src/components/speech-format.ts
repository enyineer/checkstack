import { formatBytes } from "@checkstack/ui";

/** A download size, or nothing while the size is not known (never a made-up "0 B"). */
export function downloadSize({ bytes }: { bytes: number }): string | undefined {
  return Number.isFinite(bytes) && bytes > 0 ? formatBytes(bytes) : undefined;
}
