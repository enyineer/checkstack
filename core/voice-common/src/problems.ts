import { z } from "zod";
import { resolveSettingsPath, Versioned } from "@checkstack/common";
import {
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  defineAlertType,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { defineProblemKind } from "@checkstack/problems-common";
import { voiceAccess } from "./access";
import { PhoneCheckStageSchema } from "./call-failure";
import { pluginMetadata } from "./plugin-metadata";
import { voiceSettingsPage } from "./settings";

/** A working provider closes the problem at once; a relapse counts as flapping. */
export const PHONE_PROVIDER_PROBLEM_RECOVERY_MS = 0;

/**
 * "Phone calls are not working": the active phone provider cannot place calls
 * (unreachable, sign-in rejected, account or settings broken, no voice), so
 * on-call alerts cannot reach people by phone. Never opens because of the person
 * called. Admin-only: whoever may manage the phone provider sees it and hears
 * about it without a follow (never by phone).
 */
export const phoneProviderProblem = defineProblemKind({
  plugin: pluginMetadata,
  id: "provider-down",
  label: "Phone calls are not working",
  description:
    "The phone provider cannot place calls, so on-call alerts cannot reach people by phone.",
  icon: "PhoneOff",
  key: new Versioned({
    version: 1,
    schema: z.object({ providerId: z.string().min(1).max(64) }),
  }),
  evidence: new Versioned({
    version: 1,
    schema: z.object({
      providerName: z.string(),
      stage: PhoneCheckStageSchema,
      reason: z.string(),
      failedAlertCalls: z.number().int().min(0),
    }),
  }),
  gate: { by: "rule", rule: voiceAccess.provider },
  gateId: (key) => key.providerId,
  recovery: { defaultMs: PHONE_PROVIDER_PROBLEM_RECOVERY_MS },
  defaultFollowers: "gate-rule-holders",
});

/** The phone provider as a followable notification resource. */
export interface PhoneProviderFollowResource {
  providerId: string;
  label: string;
}

export const phoneProviderTarget = defineNotificationTarget({
  plugin: pluginMetadata,
  id: "phone-provider",
  resourceKind: "phone-provider",
  keyOf: ({ providerId }: PhoneProviderFollowResource) => providerId,
  labelOf: ({ label }) => label,
  linkOf: () =>
    resolveSettingsPath({ page: voiceSettingsPage, section: "provider" }),
});

/**
 * The alert type of the problem's messages. The phone channel declines it: an
 * alert about broken phone calls must not be delivered by a phone call.
 */
export const phoneProviderAlertType = defineAlertType({
  plugin: pluginMetadata,
  id: "provider-down",
  about: [phoneProviderTarget],
  label: "Phone calls are not working",
  description: "The phone provider failing and working again. Never sent as a phone call.",
  icon: "PhoneOff",
});

export const createPhoneProviderSubject = createSubjectKindBuilder({
  plugin: pluginMetadata,
  id: "phone-provider",
});

export const phoneProviderCollapseKey = createCollapseKeyBuilder({
  plugin: pluginMetadata,
  id: "provider-down",
});
