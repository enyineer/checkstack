import type { UsageReportingLevel } from "@checkstack/usage-reporting-common";

const LEVEL_NAMES: Record<UsageReportingLevel, string> = {
  off: "Off",
  basic: "Basic",
  usage: "Usage",
  errors: "Errors",
};

/** The level as shown to people (sentence case). */
export function describeLevel({ level }: { level: UsageReportingLevel }): string {
  return LEVEL_NAMES[level];
}

/** The last report status as a short phrase (`ok`, `http-503`, `timeout`...). */
export function formatReportStatus({
  status,
}: {
  status: string | null;
}): string {
  if (status === null) return "Not sent";
  if (status === "ok") return "Delivered";
  if (status === "timeout") return "Failed: timed out";
  const http = /^http-(\d{3})$/.exec(status);
  if (http) return `Failed: server answered ${http[1]}`;
  return `Failed: ${status}`;
}
