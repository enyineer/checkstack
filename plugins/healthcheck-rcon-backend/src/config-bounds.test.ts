import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { RconHealthCheckStrategy as StrategyRconHealthCheckStrategy } from "./strategy";
import { CommandCollector as CommandCommandCollector } from "./command-collector";
import { MinecraftPlayersCollector as MinecraftPlayersMinecraftPlayersCollector } from "./collectors/minecraft-players";
import { MinecraftServerCollector as MinecraftServerMinecraftServerCollector } from "./collectors/minecraft-server";
import { SourcePlayersCollector as SourcePlayersSourcePlayersCollector } from "./collectors/source-players";
import { SourceStatusCollector as SourceStatusSourceStatusCollector } from "./collectors/source-status";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyRconHealthCheckStrategy().config.schema,
  command: new CommandCommandCollector().config.schema,
  minecraftPlayers: new MinecraftPlayersMinecraftPlayersCollector().config.schema,
  minecraftServer: new MinecraftServerMinecraftServerCollector().config.schema,
  sourcePlayers: new SourcePlayersSourcePlayersCollector().config.schema,
  sourceStatus: new SourceStatusSourceStatusCollector().config.schema,
};

/** `patch` must be rejected on top of a `base` that is itself valid. */
function expectRejected({
  role,
  base,
  patch,
}: {
  role: string;
  base: Record<string, unknown>;
  patch: Record<string, unknown>;
}): void {
  const schema = schemas[role];
  if (!schema) throw new Error(`unknown role ${role}`);
  expect(schema.safeParse(base).success).toBe(true);
  expect(schema.safeParse({ ...base, ...patch }).success).toBe(false);
}

describe("RCON config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects a host longer than a DNS name", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", password: "p" },
      patch: { host: "x".repeat(254) },
    });
  });

  test("strategy: rejects a password above 1024 characters", () => {
    expectRejected({
      role: "strategy",
      base: { host: "h", password: "p" },
      patch: { password: "x".repeat(1025) },
    });
  });

  test("command: rejects a command above 10000 characters", () => {
    expectRejected({
      role: "command",
      base: { command: "list" },
      patch: { command: "x".repeat(10001) },
    });
  });
});
