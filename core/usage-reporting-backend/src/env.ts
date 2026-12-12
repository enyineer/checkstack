import {
  DEFAULT_USAGE_REPORT_ENDPOINT,
  UsageReportingLevelSchema,
  type UsageReportingLevel,
} from "@checkstack/usage-reporting-common";

export interface UsageReportingEnv {
  /**
   * The level the environment fixes, or undefined when the admin decides.
   * `DO_NOT_TRACK=1` always wins and means `off`.
   */
  override: UsageReportingLevel | undefined;
  /** Where reports are POSTed. */
  endpoint: string;
  /** A set but unusable env value, for a warning at startup. */
  ignored: string[];
}

const TRUTHY = new Set(["1", "true", "yes", "on"]);

/**
 * Read the usage reporting environment overrides. Pure: pass `process.env`.
 *
 * - `DO_NOT_TRACK=1` -> `off` (the community convention; wins over everything).
 * - `CHECKSTACK_USAGE_REPORTING=off|basic|usage|errors` pre-answers the choice.
 * - `CHECKSTACK_USAGE_REPORTING_ENDPOINT` overrides the ingest URL (http/https).
 */
export function parseUsageReportingEnv({
  env,
}: {
  env: Record<string, string | undefined>;
}): UsageReportingEnv {
  const ignored: string[] = [];

  let override: UsageReportingLevel | undefined;
  const doNotTrack = env.DO_NOT_TRACK?.trim().toLowerCase();
  if (doNotTrack !== undefined && TRUTHY.has(doNotTrack)) {
    override = "off";
  } else {
    const raw = env.CHECKSTACK_USAGE_REPORTING?.trim().toLowerCase();
    if (raw !== undefined && raw !== "") {
      const parsed = UsageReportingLevelSchema.safeParse(raw);
      if (parsed.success) override = parsed.data;
      else ignored.push("CHECKSTACK_USAGE_REPORTING");
    }
  }

  let endpoint = DEFAULT_USAGE_REPORT_ENDPOINT;
  const rawEndpoint = env.CHECKSTACK_USAGE_REPORTING_ENDPOINT?.trim();
  if (rawEndpoint !== undefined && rawEndpoint !== "") {
    try {
      const url = new URL(rawEndpoint);
      if (url.protocol === "https:" || url.protocol === "http:") {
        endpoint = url.toString();
      } else {
        ignored.push("CHECKSTACK_USAGE_REPORTING_ENDPOINT");
      }
    } catch {
      ignored.push("CHECKSTACK_USAGE_REPORTING_ENDPOINT");
    }
  }

  return { override, endpoint, ignored };
}
