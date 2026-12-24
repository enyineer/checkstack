import type { SizeCapConfig } from "@checkstack/script-packages-common";

export type SizeCapVerdict =
  | { level: "ok" }
  | { level: "warn"; message: string }
  | { level: "block"; message: string };

function mb(bytes: number): string {
  return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`;
}

/**
 * Evaluate a resolved total size against the configured cap. `block` should
 * refuse the install; `warn` surfaces a non-fatal notice in the admin UI.
 */
export function evaluateSizeCap({
  totalSizeBytes,
  cap,
}: {
  totalSizeBytes: number;
  cap: SizeCapConfig;
}): SizeCapVerdict {
  if (totalSizeBytes > cap.blockBytes) {
    return {
      level: "block",
      message: `The packages need ${mb(totalSizeBytes)}, but the size limit is ${mb(
        cap.blockBytes,
      )}. Remove packages or raise the limit.`,
    };
  }
  if (totalSizeBytes > cap.warnBytes) {
    return {
      level: "warn",
      message: `The packages need ${mb(totalSizeBytes)}, more than the ${mb(
        cap.warnBytes,
      )} you want to be warned about.`,
    };
  }
  return { level: "ok" };
}
