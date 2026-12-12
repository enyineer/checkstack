import { describe, it, expect } from "bun:test";
import { telegramConfigSchemaV1, telegramUserConfigSchema } from "./index";
describe("notification-telegram-backend config bounds", () => {
  it("admin accepts a valid config", () => {
    expect(telegramConfigSchemaV1.safeParse({ botToken: "123:abc" }).success).toBe(true);
  });
  it("admin rejects an oversized token", () => {
    expect(telegramConfigSchemaV1.safeParse({ botToken: "x".repeat(513) }).success).toBe(false);
  });
  it("admin accepts a webhook secret in Telegram's charset and rejects others", () => {
    expect(telegramConfigSchemaV1.safeParse({ botToken: "1:a", webhookSecret: "a_B-9" }).success).toBe(true);
    expect(telegramConfigSchemaV1.safeParse({ botToken: "1:a", webhookSecret: "a b" }).success).toBe(false);
  });
  it("user accepts a valid config", () => {
    expect(telegramUserConfigSchema.safeParse({ chatId: "42" }).success).toBe(true);
  });
  it("user rejects an empty chat id", () => {
    expect(telegramUserConfigSchema.safeParse({ chatId: "" }).success).toBe(false);
  });
  it("user rejects an oversized chat id", () => {
    expect(telegramUserConfigSchema.safeParse({ chatId: "x".repeat(129) }).success).toBe(false);
  });
});
