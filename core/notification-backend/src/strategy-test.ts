import { type ErasedNotificationSendContext, type NotificationPayload } from "@checkstack/notification-backend-api";
import { isSecretSchema } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/backend-api";
import {
  extractErrorMessage,
  runConnectionTest,
  type ConnectionTestOutcome,
} from "@checkstack/common";
import type { z } from "zod";

/** The outcome of one delivery strategy test (the setup page's Test panel). */
export interface StrategyTestResult {
  ok: boolean;
  message: string;
  details?: string;
  durationMs?: number;
}

/** The part of a registered strategy the test reads. */
export interface TestableStrategy {
  qualifiedId: string;
  config: { readonly schema: z.ZodType };
  send(
    context: ErasedNotificationSendContext,
  ): Promise<{ success: boolean; error?: string }>;
  /** Present for a channel that declares `capabilities.connectionTest`. */
  capabilities?: { connectionTest: boolean };
  testConnection?(args: {
    config: unknown;
    logger: Logger;
    signal?: AbortSignal;
  }): Promise<ConnectionTestOutcome>;
}

/** How long a strategy's no-send connection check may take before it counts as failed. */
export const CONNECTION_TEST_TIMEOUT_MS = 15_000;

/**
 * Fill every blank secret of a draft config with the stored value, the same
 * way saving does (a blank secret field keeps what is stored). Non-secret
 * fields are never taken from storage: the draft is what is being tested.
 */
export function mergeKeptSecrets({
  schema,
  draft,
  stored,
}: {
  schema: z.ZodType;
  draft: Record<string, unknown>;
  stored: Record<string, unknown> | undefined;
}): Record<string, unknown> {
  if (!stored || !("shape" in schema)) return draft;
  const shape = (schema as unknown as z.ZodObject<z.ZodRawShape>).shape;
  const merged: Record<string, unknown> = { ...draft };
  for (const [key, fieldSchema] of Object.entries(shape)) {
    if (!isSecretSchema(fieldSchema as z.ZodTypeAny)) continue;
    const value = merged[key];
    const blank =
      value === undefined || value === null || (typeof value === "string" && value.trim() === "");
    if (blank && stored[key] !== undefined) merged[key] = stored[key];
  }
  return merged;
}

/** The sample message every strategy test delivers. */
export function buildTestNotification({
  channelLabel,
  settingsUrl,
}: {
  channelLabel: string;
  settingsUrl: string;
}): NotificationPayload {
  return {
    title: "🧪 Test Notification",
    body: `This is a **test notification** from Checkstack!\n\nIf you're seeing this, your *${channelLabel}* channel is working correctly.\n\n✅ Markdown formatting\n✅ Emoji support\n✅ Action buttons (below)`,
    importance: "info",
    action: { label: "Open notification settings", url: settingsUrl },
    fields: [
      { name: "Channel", value: channelLabel, inline: true },
      { name: "Status", value: "Working", inline: true },
    ],
    source: "Test notification",
    timestamp: new Date().toISOString(),
    type: "notification",
  };
}

/** Every secret value of a config, to keep it out of a returned error. */
function secretValues({
  schema,
  config,
}: {
  schema: z.ZodType;
  config: Record<string, unknown>;
}): string[] {
  if (!("shape" in schema)) return [];
  const shape = (schema as unknown as z.ZodObject<z.ZodRawShape>).shape;
  const values: string[] = [];
  for (const [key, fieldSchema] of Object.entries(shape)) {
    const value = config[key];
    if (
      isSecretSchema(fieldSchema as z.ZodTypeAny) &&
      typeof value === "string" &&
      value.length >= 4
    ) {
      values.push(value);
    }
  }
  return values;
}

function maskSecrets({ text, values }: { text: string; values: string[] }): string {
  let masked = text;
  for (const value of values) masked = masked.split(value).join("***");
  return masked;
}

/**
 * Test a strategy with a DRAFT admin config (nothing is saved). A blank secret
 * keeps its stored value. When the channel declares a connection check
 * (`capabilities.connectionTest`) it runs FIRST and needs no address: a failed
 * check is returned as is and nothing is sent. Then a test message is
 * delivered to the caller. A transport failure is `ok: false` with the
 * strategy's error; a caller without an address on the channel gets a message
 * telling them how to add one (after a passing connection check, that the
 * connection works).
 */
export async function testStrategyDraft({
  strategy,
  channelLabel,
  draftConfig,
  storedConfig,
  layoutConfig,
  user,
  contact,
  userConfig,
  settingsUrl,
  logger,
  now = () => Date.now(),
}: {
  strategy: TestableStrategy;
  channelLabel: string;
  draftConfig: Record<string, unknown> | undefined;
  /** The saved (decrypted) config: the base when no draft is sent, and the source of kept secrets. */
  storedConfig: Record<string, unknown> | undefined;
  layoutConfig: unknown;
  user: { userId: string; email?: string; displayName?: string };
  /** The caller's address on this channel (undefined when they have none). */
  contact: string | undefined;
  userConfig: unknown;
  settingsUrl: string;
  logger: Logger;
  now?: () => number;
}): Promise<StrategyTestResult> {
  const schema = strategy.config.schema;
  const candidate = draftConfig
    ? mergeKeptSecrets({ schema, draft: draftConfig, stored: storedConfig })
    : storedConfig;
  if (candidate === undefined) {
    return {
      ok: false,
      message: "Nothing to test yet. Fill in the settings first.",
    };
  }
  const parsed = schema.safeParse(candidate);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    return {
      ok: false,
      message: "These settings are not valid yet.",
      details: `${where}${issue?.message ?? "Invalid configuration"}`,
    };
  }
  const secretsOfCandidate = secretValues({ schema, config: candidate });
  const check = strategy.capabilities?.connectionTest ? strategy.testConnection : undefined;
  let connection: StrategyTestResult | undefined;
  if (check) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONNECTION_TEST_TIMEOUT_MS);
    try {
      connection = await runConnectionTest({
        test: () =>
          check.call(strategy, {
            config: candidate,
            logger,
            signal: controller.signal,
          }),
      });
    } finally {
      clearTimeout(timer);
    }
    connection = {
      ...connection,
      message: maskSecrets({ text: connection.message, values: secretsOfCandidate }),
      ...(connection.details === undefined
        ? {}
        : { details: maskSecrets({ text: connection.details, values: secretsOfCandidate }) }),
    };
    if (!connection.ok) return connection;
  }
  if (!contact) {
    if (connection) {
      return {
        ...connection,
        message: `${connection.message} Add your address under Settings > Notifications > Your channels to also send a test message.`,
      };
    }
    return {
      ok: false,
      message: `You have no address on ${channelLabel} yet, so there is nowhere to send the test. Add yours under Settings > Notifications > Your channels, then test again.`,
    };
  }

  const started = now();
  const secrets = secretsOfCandidate;
  try {
    const result = await strategy.send({
      user,
      contact,
      notification: buildTestNotification({ channelLabel, settingsUrl }),
      strategyConfig: candidate,
      userConfig,
      layoutConfig,
      logger,
    });
    const durationMs = Math.max(0, now() - started);
    if (result.success) {
      return {
        ok: true,
        message: `Sent a test message to your ${channelLabel} address. Check that it arrived.`,
        durationMs,
      };
    }
    return {
      ok: false,
      message: `${channelLabel} did not accept the test message.`,
      details: maskSecrets({
        text: result.error ?? "No error was reported.",
        values: secrets,
      }),
      durationMs,
    };
  } catch (error) {
    return {
      ok: false,
      message: `Could not reach ${channelLabel}.`,
      details: maskSecrets({
        text: extractErrorMessage(error, "Failed to send the test message"),
        values: secrets,
      }),
      durationMs: Math.max(0, now() - started),
    };
  }
}
