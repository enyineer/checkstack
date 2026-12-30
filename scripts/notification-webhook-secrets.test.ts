import { beforeAll, describe, expect, it } from "bun:test";
import { ConfigServiceImpl } from "../core/backend/src/services/config-service";
import { isEncrypted } from "../core/backend-api/src/host";
import {
  mergeConfigSecrets,
  redactConfigSecrets,
  storedSecretFieldsOf,
  type SafeDatabase,
} from "../core/backend-api/src/index";
import { toJsonSchema, type Logger, type Versioned } from "../core/common/src/index";
import { discordStrategy } from "../plugins/notification-discord-backend/src/index";
import { slackStrategy } from "../plugins/notification-slack-backend/src/index";
import { webhookStrategy } from "../plugins/notification-webhook-backend/src/index";

/**
 * SECURITY: an incoming webhook URL is a credential (whoever has it can post).
 * The addresses of people and teams are encrypted at rest and never returned.
 */
const logger: Logger = { info() {}, warn() {}, error() {}, debug() {} };
const URL_ = "https://hooks.example.com/services/T0/B0/clear-token";

const cases: Array<{ name: string; field: string; config: Versioned<unknown> | undefined }> = [
  { name: "slack person", field: "webhookUrl", config: slackStrategy.userConfig },
  { name: "slack team", field: "webhookUrl", config: slackStrategy.team?.address },
  { name: "discord person", field: "webhookUrl", config: discordStrategy.userConfig },
  { name: "discord team", field: "webhookUrl", config: discordStrategy.team?.address },
  { name: "webhook person", field: "url", config: webhookStrategy.userConfig },
  { name: "webhook team", field: "url", config: webhookStrategy.team?.address },
];

/** One stored row that a read and an upsert go through. */
function dbOver(row: { data: { data: Record<string, unknown> } }) {
  return {
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => [structuredClone(row)] }) }),
    }),
    insert: () => ({
      values: (value: { data: { data: Record<string, unknown> } }) => {
        row.data = value.data;
        return { onConflictDoUpdate: async () => {} };
      },
    }),
  } as unknown as SafeDatabase<Record<string, unknown>>;
}

describe.each(cases)("the webhook address of a channel ($name)", ({ field, config }) => {
  if (!config) throw new Error("the channel has no such address");
  const { schema } = config;

  beforeAll(() => {
    process.env.ENCRYPTION_MASTER_KEY ??= "0123456789abcdef".repeat(4);
  });

  it("is hidden from reads and marked as stored", () => {
    expect(redactConfigSecrets({ schema, data: { [field]: URL_ } })).toEqual({});
    expect(storedSecretFieldsOf({ schema, data: { [field]: URL_ } })).toEqual([field]);
    expect(toJsonSchema(schema)).toMatchObject({
      properties: { [field]: { "x-secret": true } },
    });
  });

  it("stays when an edit leaves it blank, and is still checked when typed", () => {
    const merged = mergeConfigSecrets({ schema, incoming: {}, stored: { [field]: URL_ } });
    expect(config.safeValidate(merged).success).toBe(true);
    expect(config.safeValidate({ [field]: "not a url" }).success).toBe(false);
  });

  it("works when an older release stored it in the clear, and is encrypted by the read", async () => {
    const row = { data: { version: 1, pluginId: "notification", data: { [field]: URL_ } } };
    const service = new ConfigServiceImpl("notification", dbOver(row), logger, {
      reencryptDelayMs: 0,
    });
    const read = async () => (await service.get({ id: "x", config })) as Record<string, unknown>;
    expect((await read())[field]).toBe(URL_);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(isEncrypted(String(row.data.data[field]))).toBe(true);
    expect((await read())[field]).toBe(URL_);
  });
});
