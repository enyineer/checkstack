import {
  NATIVE_SCHEDULE_PROVIDER_ID,
  type ScheduleProviderInfo,
} from "@checkstack/oncall-common";

/** Qualified id of the schedule provider Checkstack ships for its own schedules. */
export const NATIVE_PROVIDER = NATIVE_SCHEDULE_PROVIDER_ID;

/** Where a new schedule's rotation comes from. */
export interface ExternalSourceDraft {
  providerId: string;
  connectionId: string | null;
  externalScheduleId: string | null;
  externalScheduleName: string | null;
}

export const nativeSource = (): ExternalSourceDraft => ({
  providerId: NATIVE_PROVIDER,
  connectionId: null,
  externalScheduleId: null,
  externalScheduleName: null,
});

export const isExternalSource = ({
  source,
}: {
  source: ExternalSourceDraft;
}): boolean => source.providerId !== NATIVE_PROVIDER;

/**
 * A provider's display name: the label the provider declared, else (provider
 * list not loaded yet, or the provider was uninstalled) the local part of its
 * qualified id, capitalized.
 */
export function providerLabel({
  providerId,
  providers = [],
}: {
  providerId: string;
  providers?: ReadonlyArray<Pick<ScheduleProviderInfo, "id" | "label">>;
}): string {
  const declared = providers.find((p) => p.id === providerId)?.label;
  if (declared) return declared;
  const local = providerId.includes(".")
    ? providerId.slice(providerId.indexOf(".") + 1)
    : providerId;
  return local.charAt(0).toUpperCase() + local.slice(1);
}

export interface ExternalSourceIssue {
  anchor: string;
  message: string;
}

export const externalSourceAnchors = {
  connection: "oc-source-connection",
  schedule: "oc-source-schedule",
} as const;

/** What stops a schedule on an external provider from being saved. */
export function externalSourceIssues({
  source,
  providers,
}: {
  source: ExternalSourceDraft;
  providers?: ReadonlyArray<Pick<ScheduleProviderInfo, "id" | "label">>;
}): ExternalSourceIssue[] {
  if (!isExternalSource({ source })) return [];
  const label = providerLabel({ providerId: source.providerId, providers });
  const issues: ExternalSourceIssue[] = [];
  if (!source.connectionId) {
    issues.push({
      anchor: externalSourceAnchors.connection,
      message: `Choose the ${label} connection to read from.`,
    });
  } else if (!source.externalScheduleId) {
    issues.push({
      anchor: externalSourceAnchors.schedule,
      message: `Choose the ${label} schedule to read from.`,
    });
  }
  return issues;
}

/** Switching provider or connection forgets what depended on it. */
export function changeSource({
  source,
  patch,
}: {
  source: ExternalSourceDraft;
  patch: Partial<Pick<ExternalSourceDraft, "providerId" | "connectionId">>;
}): ExternalSourceDraft {
  if (
    patch.providerId !== undefined &&
    patch.providerId !== source.providerId
  ) {
    return { ...nativeSource(), providerId: patch.providerId };
  }
  if (
    patch.connectionId !== undefined &&
    patch.connectionId !== source.connectionId
  ) {
    return {
      ...source,
      connectionId: patch.connectionId,
      externalScheduleId: null,
      externalScheduleName: null,
    };
  }
  return source;
}

/** How a person on an external schedule resolves, in words. */
export function describeMatch({
  source,
  userName,
}: {
  source: "manual" | "email" | null;
  userName: string | null;
}): string {
  if (source === null) return "No Checkstack user: cannot be alerted";
  const who = userName ?? "a Checkstack user";
  return source === "email"
    ? `${who} (matched by verified email)`
    : `${who} (chosen by hand)`;
}
