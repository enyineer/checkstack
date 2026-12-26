import { describe, expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Logger } from "@checkstack/common";
import { describeAttempts } from "./delivery-attempts";
import * as schema from "./schema";

const warnings: string[] = [];
const logger = {
  debug() {},
  info() {},
  warn: (message: string) => warnings.push(message),
  error() {},
} as unknown as Logger;

/** Real query building over a client that answers with these (id, title, user) rows. */
function databaseWith(rows: string[][]) {
  const queries: unknown[][] = [];
  const client = {
    query: async (_config: unknown, values?: unknown[]) => {
      queries.push(values ?? []);
      return { rows, fields: [], rowCount: rows.length };
    },
  };
  return { database: drizzle({ client: client as never, schema }) as never, queries };
}

describe("describeAttempts", () => {
  it("names the person and the notification with one query and one lookup per person", async () => {
    const { database, queries } = databaseWith([
      ["n1", "API is down", "u1"],
      ["n2", "API is back", "u1"],
      ["n3", "Disk is full", "u2"],
    ]);
    const asked: string[] = [];
    const result = await describeAttempts({
      database,
      logger,
      notificationIds: ["n1", "n1", "n2", "n3"],
      getUser: async ({ userId }) => {
        asked.push(userId);
        return userId === "u1"
          ? { name: "Ada Lovelace", email: "ada@example.com" }
          : { name: null, email: "bob@example.com" };
      },
    });
    expect(result.get("n1")).toEqual({
      recipientName: "Ada Lovelace",
      notificationTitle: "API is down",
    });
    // Nobody without a name shows up as an id.
    expect(result.get("n3")?.recipientName).toBe("bob@example.com");
    expect(asked.sort()).toEqual(["u1", "u2"]);
    expect(queries).toHaveLength(1);
  });

  it("keeps the row when the person is gone or cannot be read", async () => {
    const { database } = databaseWith([
      ["n1", "API is down", "gone"],
      ["n2", "API is back", "broken"],
    ]);
    const result = await describeAttempts({
      database,
      logger,
      notificationIds: ["n1", "n2"],
      getUser: async ({ userId }) => {
        if (userId === "broken") throw new Error("auth is down");
        return undefined;
      },
    });
    expect(result.get("n1")).toEqual({ recipientName: null, notificationTitle: "API is down" });
    expect(result.get("n2")).toEqual({ recipientName: null, notificationTitle: "API is back" });
    expect(warnings.join()).toContain("auth is down");
  });

  it("asks nothing for an empty page", async () => {
    const { database, queries } = databaseWith([]);
    const result = await describeAttempts({
      database,
      logger,
      notificationIds: [],
      getUser: async () => undefined,
    });
    expect(result.size).toBe(0);
    expect(queries).toHaveLength(0);
  });
});
