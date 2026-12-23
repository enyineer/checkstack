import { requiredMessage } from "@checkstack/common";
import type {
  PagingSyncProviderInfo,
  PagingSyncTarget,
} from "@checkstack/oncall-common";

/** What the person fills in to point pages at an external incident system. */
export interface TargetDraft {
  name: string;
  providerId: string;
  connectionId: string;
  /** The service in the external system; empty = the provider's default. */
  externalServiceId: string;
}

export const emptyTargetDraft = (): TargetDraft => ({
  name: "",
  providerId: "",
  connectionId: "",
  externalServiceId: "",
});

/** What stops the draft from being saved, in the order the form asks for it. */
export function targetDraftIssues({ draft }: { draft: TargetDraft }): string[] {
  const issues: string[] = [];
  if (!draft.providerId)
    issues.push("Choose the incident tool to mirror pages to.");
  else if (!draft.connectionId)
    issues.push("Choose the connection to sign in with.");
  if (draft.name.trim().length === 0) issues.push(requiredMessage({ field: "name" }));
  return issues;
}

/** Switching provider forgets what depended on it (its connection and service). */
export function changeDraftProvider({
  draft,
  providerId,
}: {
  draft: TargetDraft;
  providerId: string;
}): TargetDraft {
  return providerId === draft.providerId
    ? draft
    : { ...draft, providerId, connectionId: "", externalServiceId: "" };
}

/** Switching connection forgets the service (it belongs to the other account). */
export function changeDraftConnection({
  draft,
  connectionId,
}: {
  draft: TargetDraft;
  connectionId: string;
}): TargetDraft {
  return connectionId === draft.connectionId
    ? draft
    : { ...draft, connectionId, externalServiceId: "" };
}

/** The provider's display name, else the local part of its qualified id. */
export function syncProviderLabel({
  providerId,
  providers,
}: {
  providerId: string;
  providers: ReadonlyArray<Pick<PagingSyncProviderInfo, "id" | "label">>;
}): string {
  const declared = providers.find((p) => p.id === providerId)?.label;
  if (declared) return declared;
  const dot = providerId.indexOf(".");
  const local = dot === -1 ? providerId : providerId.slice(dot + 1);
  return local.charAt(0).toUpperCase() + local.slice(1);
}

/** "Prod pager: PagerDuty, service P123, paused" in one line for confirmations. */
export function describeTarget({
  target,
  providers,
}: {
  target: Pick<
    PagingSyncTarget,
    "name" | "providerId" | "externalServiceId" | "enabled"
  >;
  providers: ReadonlyArray<Pick<PagingSyncProviderInfo, "id" | "label">>;
}): string {
  const parts = [
    syncProviderLabel({ providerId: target.providerId, providers }),
  ];
  if (target.externalServiceId)
    parts.push(`service ${target.externalServiceId}`);
  if (!target.enabled) parts.push("paused");
  return `${target.name}: ${parts.join(", ")}`;
}
