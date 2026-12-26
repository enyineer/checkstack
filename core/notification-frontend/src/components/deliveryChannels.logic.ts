import {
  configSaveErrors,
  prepareConfigSubmit,
  type FieldErrorMap,
  type JsonSchema,
} from "@checkstack/ui";
import { countLabel, type PluginIcon, type StatusOrNeutral } from "@checkstack/common";

/**
 * Pure rules of the delivery channel list and setup page (Settings >
 * Notification routing): what a row shows, what is missing, what the draft
 * looks like and whether it changed.
 */

/** A delivery channel as `getDeliveryStrategies` returns it. */
export interface DeliveryStrategy {
  qualifiedId: string;
  displayName: string;
  description?: string;
  icon?: PluginIcon;
  ownerPluginId: string;
  contactResolution: {
    type: "auth-email" | "user-config" | "oauth-link" | "identity" | "custom";
    field?: string;
  };
  requiresUserConfig: boolean;
  requiresOAuthLink: boolean;
  configSchema: Record<string, unknown>;
  userConfigSchema?: Record<string, unknown>;
  /** Layout config schema for admin customization (logo, colors, etc.) */
  layoutConfigSchema?: Record<string, unknown>;
  enabled: boolean;
  /** Whether it has every setting it needs to deliver (the server's verdict). */
  configured: boolean;
  /** What its last deliveries say. */
  delivery: { state: "unknown" | "working" } | { state: "failing"; reason: string };
  /** The saved settings, secrets removed. Undefined until something is saved. */
  config?: Record<string, unknown>;
  /** The secret settings that hold a stored value (a blank input keeps only these). */
  storedSecretFields: string[];
  /** Current layout config values */
  layoutConfig?: Record<string, unknown>;
  /** Markdown instructions for admins (setup guides, etc.) */
  adminInstructions?: string;
  /** Where the service sends button clicks (channels with an Acknowledge button). */
  interactionsUrl?: string;
}

/** How a channel finds each person, in plain words (no transport jargon). */
export function contactResolutionLabel({
  type,
}: {
  type: DeliveryStrategy["contactResolution"]["type"];
}): string {
  switch (type) {
    case "auth-email": {
      return "Uses each person's sign-in email";
    }
    case "user-config": {
      return "Each person enters their own address";
    }
    case "oauth-link": {
      return "Each person connects their own account";
    }
    case "identity": {
      return "Each person adds their own address";
    }
    default: {
      // `custom`: the channel resolves each person itself.
      return "Set up per person";
    }
  }
}

/** The field names of a strategy's admin settings. */
function propertyKeys({ schema }: { schema: Record<string, unknown> }): string[] {
  const properties = schema.properties;
  return properties && typeof properties === "object" ? Object.keys(properties) : [];
}

/** Whether the channel has admin settings at all (some are enable-only). */
export function hasConfigFields({ strategy }: { strategy: DeliveryStrategy }): boolean {
  return propertyKeys({ schema: strategy.configSchema }).length > 0;
}

/**
 * What the list says about a channel. The server decides whether it is set up
 * (`configured`) and how its last deliveries went (`delivery`).
 */
export type ChannelStatus = "not-set-up" | "off" | "on" | "working" | "not-working";

/** The status of a channel: missing settings win over the on/off switch. */
export function channelStatus({
  strategy,
}: {
  strategy: Pick<DeliveryStrategy, "configured" | "enabled" | "delivery">;
}): ChannelStatus {
  if (!strategy.configured) return "not-set-up";
  if (!strategy.enabled) return "off";
  switch (strategy.delivery.state) {
    case "working": {
      return "working";
    }
    case "failing": {
      return "not-working";
    }
    case "unknown": {
      return "on";
    }
  }
}

/**
 * The glyph and word of a status. "On" without deliveries has no green: nobody
 * knows yet whether it works.
 */
export function statusBadgeOf({ status }: { status: ChannelStatus }): {
  status: StatusOrNeutral;
  label: string;
} {
  switch (status) {
    case "working": {
      return { status: "up", label: "Working" };
    }
    case "not-working": {
      return { status: "down", label: "Not working" };
    }
    case "not-set-up": {
      return { status: "nodata", label: "Not set up" };
    }
    case "on": {
      return { status: "neutral", label: "On, not used lately" };
    }
    case "off": {
      return { status: "neutral", label: "Off" };
    }
  }
}

/** One row of the channel list. */
export interface ChannelRow {
  strategyId: string;
  name: string;
  description: string;
  icon: PluginIcon | undefined;
  status: ChannelStatus;
  badge: { status: StatusOrNeutral; label: string };
  /** Why it does not work, from its last delivery. */
  reason: string | undefined;
  /** "Set up" while required settings are missing, otherwise "Edit". */
  actionLabel: "Set up" | "Edit";
}

/** The list rows, sorted by name. */
export function channelRows({
  strategies,
}: {
  strategies: readonly DeliveryStrategy[];
}): ChannelRow[] {
  return strategies
    .toSorted((a, b) => a.displayName.localeCompare(b.displayName))
    .map((strategy) => {
      const status = channelStatus({ strategy });
      return {
        strategyId: strategy.qualifiedId,
        name: strategy.displayName,
        description:
          strategy.description ?? contactResolutionLabel({ type: strategy.contactResolution.type }),
        icon: strategy.icon,
        status,
        badge: statusBadgeOf({ status }),
        reason:
          status === "not-working" && strategy.delivery.state === "failing"
            ? strategy.delivery.reason
            : undefined,
        actionLabel: status === "not-set-up" ? "Set up" : "Edit",
      };
    });
}

// --- Setup page -------------------------------------------------------------

/** Anchor prefix of the setup page's sections. */
export const CHANNEL_EDITOR_PREFIX = "dc";
/** Prefix of the settings fields' DOM ids. */
export const CHANNEL_FIELD_PREFIX = "dc-field";
/** Prefix of the layout fields' DOM ids. */
export const CHANNEL_LAYOUT_FIELD_PREFIX = "dc-layout-field";
/** Id of the "Before you start" section (the channel's own setup guide). */
export const CHANNEL_GUIDE_SECTION = "guide";
/** Id of the layout section (email layout). */
export const CHANNEL_LAYOUT_SECTION = "layout";
/** Id of the section holding the personal-channel sign-in and matching panel. */
export const CHANNEL_PEOPLE_SECTION = "people";

/**
 * Secret settings whose stored value a blank input keeps: only those the
 * server says are really stored. An optional secret that was never saved is not
 * kept (it reads as empty, not "stored"), and nothing is kept while nothing is
 * saved yet (a required secret must then be typed).
 */
export function channelKeptSecrets({
  strategy,
}: {
  strategy: Pick<DeliveryStrategy, "storedSecretFields">;
}): string[] {
  return [...strategy.storedSecretFields];
}

/** A blank input and a missing key mean the same. */
const isBlank = (entry: unknown): boolean => entry === undefined || entry === "";

/** Whether two config drafts differ (a blank and a missing key are equal). */
export function configDraftChanged({
  initial,
  value,
}: {
  initial: Record<string, unknown>;
  value: Record<string, unknown>;
}): boolean {
  const keys = new Set([...Object.keys(initial), ...Object.keys(value)]);
  for (const key of keys) {
    const before = initial[key];
    const after = value[key];
    if (isBlank(before) && isBlank(after)) continue;
    if (JSON.stringify(before) !== JSON.stringify(after)) return true;
  }
  return false;
}

/** Whether the setup draft differs from what the page opened with. */
export function channelDraftDirty({
  initial,
  draft,
}: {
  initial: { config: Record<string, unknown>; layout: Record<string, unknown>; enabled: boolean };
  draft: { config: Record<string, unknown>; layout: Record<string, unknown>; enabled: boolean };
}): boolean {
  return (
    initial.enabled !== draft.enabled ||
    configDraftChanged({ initial: initial.config, value: draft.config }) ||
    configDraftChanged({ initial: initial.layout, value: draft.layout })
  );
}

/** The save bar's line: what saving does. */
export function channelSaveSummary({
  name,
  enabled,
  wasEnabled,
}: {
  name: string;
  enabled: boolean;
  wasEnabled: boolean;
}): string {
  if (enabled && !wasEnabled) return `Saves the ${name} settings and turns the channel on for everyone.`;
  if (!enabled && wasEnabled) return `Saves the ${name} settings and turns the channel off. Nothing is delivered through it.`;
  return enabled
    ? `Saves the ${name} settings. Deliveries use them right away.`
    : `Saves the ${name} settings. The channel stays off.`;
}

/** Why the test cannot run yet, when it cannot. */
export function channelTestDisabledReason({
  issueCount,
}: {
  issueCount: number;
}): string | undefined {
  return issueCount > 0 ? "Fix the settings above before testing." : undefined;
}

/**
 * Map a rejected save onto the form: field issues inline, anything else
 * as the form-level message.
 */
export function channelSaveErrors({
  schema,
  error,
}: {
  schema: JsonSchema;
  error: unknown;
}): { fieldErrors: FieldErrorMap; message: string | undefined } {
  return configSaveErrors({ schema, error, fallback: "Saving the channel failed." });
}

/** Short summary of the layout section when collapsed. */
export function layoutSummary({ value }: { value: Record<string, unknown> }): string {
  const set = Object.values(value).filter((entry) => !isBlank(entry)).length;
  return set === 0 ? "Default layout" : `${countLabel({ count: set, singular: "option" })} set`;
}

/**
 * The `testDeliveryStrategy` input for the current draft: the validated
 * settings with every blank kept secret left out (the server fills it from the
 * stored value), or the field errors that block the test.
 */
export function channelTestInput({
  strategyId,
  schema,
  value,
  stored,
  keptSecrets,
}: {
  strategyId: string;
  schema: JsonSchema;
  value: Record<string, unknown>;
  /** The saved settings (see `prepareConfigSubmit`). */
  stored?: Record<string, unknown>;
  keptSecrets: string[];
}):
  | { ok: true; input: { strategyId: string; config: Record<string, unknown> } }
  | { ok: false; errors: FieldErrorMap } {
  const prepared = prepareConfigSubmit({ schema, value, stored, keepExistingSecretFields: keptSecrets });
  if (!prepared.ok) return prepared;
  return { ok: true, input: { strategyId, config: prepared.config } };
}
