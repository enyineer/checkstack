import {
  SCHEMA_VERSION,
  type UsageReportingLevel,
  type UsageReportingSource,
} from "@checkstack/usage-reporting-common";

/** The persisted consent decision (all NULL until an admin decides). */
export interface ConsentState {
  level: UsageReportingLevel | undefined;
  acknowledgedSchemaVersion: number | undefined;
  declinedAtMajor: number | undefined;
}

/** The release major of a version string like `1.2.3`; undefined if unparsable. */
export function parseReleaseMajor({
  version,
}: {
  version: string;
}): number | undefined {
  const match = /^v?(\d+)\./.exec(version.trim());
  if (!match) return undefined;
  return Number(match[1]);
}

/**
 * The level this instance reports at, and who decided it. The environment
 * override wins; otherwise the stored admin decision; otherwise `off`.
 */
export function resolveEffectiveLevel({
  state,
  envOverride,
}: {
  state: Pick<ConsentState, "level">;
  envOverride: UsageReportingLevel | undefined;
}): { level: UsageReportingLevel; source: UsageReportingSource } {
  if (envOverride !== undefined) {
    return { level: envOverride, source: "environment" };
  }
  return { level: state.level ?? "off", source: "admin" };
}

/**
 * Whether a platform admin should be asked to choose. Never true when the
 * environment pre-answered. True when:
 * - there is no decision yet;
 * - the level is not `off` and a category was added since it was acknowledged;
 * - the level is `off` and a new release major shipped since the decline
 *   (we ask once per major, never nag within one).
 */
export function needsDecision({
  state,
  envOverride,
  schemaVersion = SCHEMA_VERSION,
  releaseMajor,
}: {
  state: ConsentState;
  envOverride: UsageReportingLevel | undefined;
  schemaVersion?: number;
  releaseMajor: number | undefined;
}): boolean {
  if (envOverride !== undefined) return false;
  if (state.level === undefined) return true;
  if (state.level !== "off") {
    return (state.acknowledgedSchemaVersion ?? 0) < schemaVersion;
  }
  if (releaseMajor === undefined) return false;
  return releaseMajor > (state.declinedAtMajor ?? 0);
}
