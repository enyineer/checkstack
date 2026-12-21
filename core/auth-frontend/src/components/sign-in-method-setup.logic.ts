import { countLabel, type StatusOrNeutral } from "@checkstack/common";
import type { AuthStrategy } from "../api";

/**
 * Pure rules of the sign-in method list and setup page
 * (`StrategiesTab`, `SignInMethodSetupPage`). See
 * `sign-in-method-setup.logic.test.ts`.
 */

/** Anchor prefix of the setup page's sections. */
export const SIGN_IN_METHOD_EDITOR_PREFIX = "sm";
/** Prefix of the config fields' DOM ids (`sm-field-<key>`). */
export const SIGN_IN_METHOD_FIELD_PREFIX = "sm-field";
/** Id of the leading "Before you start" section. */
export const BEFORE_YOU_START_SECTION = "before";

/** Whether the strategy has settings to fill in (the credential method has none). */
export function strategyHasSettings({
  strategy,
}: {
  strategy: Pick<AuthStrategy, "configSchema">;
}): boolean {
  const properties = strategy.configSchema.properties;
  return (
    typeof properties === "object" &&
    properties !== null &&
    Object.keys(properties).length > 0
  );
}

/** A method with settings is configured once a configuration is stored. */
export function strategyConfigured({
  strategy,
}: {
  strategy: Pick<AuthStrategy, "configSchema" | "config">;
}): boolean {
  return !strategyHasSettings({ strategy }) || strategy.config !== undefined;
}

/** The badge of a method: Enabled, Disabled or Not configured. */
export function presentStrategyStatus({
  strategy,
}: {
  strategy: Pick<AuthStrategy, "configSchema" | "config" | "enabled">;
}): { status: StatusOrNeutral; label: string } {
  if (strategy.enabled) return { status: "up", label: "Enabled" };
  if (!strategyConfigured({ strategy })) {
    return { status: "nodata", label: "Not configured" };
  }
  return { status: "neutral", label: "Disabled" };
}

/** "No one has signed in yet" / "1 user" / "12 users" (accounts connected to it). */
export function strategyUserCountLabel({ userCount }: { userCount: number }): string {
  if (userCount === 0) return "No users yet";
  return countLabel({ count: userCount, singular: "user" });
}

/** The link label of a list row. */
export function strategyActionLabel({
  strategy,
}: {
  strategy: Pick<AuthStrategy, "configSchema" | "config">;
}): "Set up" | "Edit" {
  return strategyHasSettings({ strategy }) && !strategyConfigured({ strategy })
    ? "Set up"
    : "Edit";
}

/** True when no method is enabled: nobody can sign in. */
export function noMethodEnabled({
  strategies,
}: {
  strategies: ReadonlyArray<Pick<AuthStrategy, "enabled">>;
}): boolean {
  return strategies.length > 0 && strategies.every((strategy) => !strategy.enabled);
}

/** What the Status section's switch does, in words an admin acts on. */
export function strategyStatusDescription({
  displayName,
}: {
  displayName: string;
}): string {
  return `Turn it on to let people sign in with ${displayName}. While it is off, people who use it cannot sign in, and nobody can start a new sign-in with it. Their accounts and data are kept.`;
}

const isBlank = (entry: unknown): boolean => entry === undefined || entry === "";

/** Whether the draft differs from what the page opened with (blank equals missing). */
export function strategyDraftDirty({
  initial,
  value,
}: {
  initial: { enabled: boolean; config: Record<string, unknown> };
  value: { enabled: boolean; config: Record<string, unknown> };
}): boolean {
  if (initial.enabled !== value.enabled) return true;
  const keys = new Set([...Object.keys(initial.config), ...Object.keys(value.config)]);
  for (const key of keys) {
    const before = initial.config[key];
    const after = value.config[key];
    if (isBlank(before) && isBlank(after)) continue;
    if (JSON.stringify(before) !== JSON.stringify(after)) return true;
  }
  return false;
}

/**
 * The lockout guard's explanation when the server refused the save because no
 * administrator would keep a working sign-in method (`PRECONDITION_FAILED`), or
 * `undefined` for any other error.
 */
export function lockoutMessageOf({ error }: { error: unknown }): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "PRECONDITION_FAILED" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return undefined;
}

/** The one line the save bar shows. */
export function strategySaveSummary({
  displayName,
  enabled,
  wasEnabled,
}: {
  displayName: string;
  enabled: boolean;
  wasEnabled: boolean;
}): string {
  if (enabled === wasEnabled) {
    return enabled
      ? `Saves the ${displayName} settings. People can keep signing in with it.`
      : `Saves the ${displayName} settings. It stays off.`;
  }
  return enabled
    ? `Saves the ${displayName} settings and turns it on.`
    : `Saves the ${displayName} settings and turns it off. People who use it can no longer sign in.`;
}

/** A stable key that changes with the draft, so a shown test result clears. */
export function testResetKey({
  enabled: _enabled,
  config,
}: {
  enabled: boolean;
  config: Record<string, unknown>;
}): string {
  return JSON.stringify(config);
}

/**
 * The secrets a blank input keeps on save: only those the server lists as
 * stored. A method that was never saved, or an optional secret never set,
 * keeps nothing, so the field reads as empty instead of "stored".
 */
export function strategyKeptSecrets({
  strategy,
}: {
  strategy: Pick<AuthStrategy, "configSchema" | "config" | "storedSecretFields">;
}): string[] {
  return strategyHasSettings({ strategy }) && strategyConfigured({ strategy })
    ? [...strategy.storedSecretFields]
    : [];
}
