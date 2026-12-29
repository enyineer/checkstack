import { describe, expect, it } from "bun:test";
import { inspect } from "node:util";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { pgTable, text } from "drizzle-orm/pg-core";
import { Client } from "pg";
import { extractErrorMessage } from "@checkstack/common";
import { keepQueryValuesOutOfErrors } from "./database-client";

const SECRET = "SESSIONTOKENRAW$&";
const sessions = pgTable("session", { token: text("token").primaryKey() });

/** A client whose connection is gone. */
class LostClient extends Client {
  override query = (() => Promise.reject(new Error("Connection terminated"))) as never;
}

describe("keepQueryValuesOutOfErrors", () => {
  it("keeps bound values out of everything a log could print, and the reason in", async () => {
    keepQueryValuesOutOfErrors();
    const db = drizzle(new LostClient(), { schema: { sessions } });
    const failures = await Promise.all(
      [
        db.select().from(sessions).where(eq(sessions.token, SECRET)),
        db.query.sessions.findFirst({ where: eq(sessions.token, SECRET) }),
        db.insert(sessions).values({ token: SECRET }),
        db.delete(sessions).where(eq(sessions.token, SECRET)),
        db.execute(sql`select ${SECRET}`),
      ].map((query) => query.then(() => undefined, (error: unknown) => error)),
    );
    for (const error of failures) {
      expect(error).toBeInstanceOf(Error);
      expect(inspect(error, { depth: 9 })).not.toContain("SESSIONTOKENRAW");
      expect(JSON.stringify(error)).not.toContain("SESSIONTOKENRAW");
      expect(extractErrorMessage(error)).toMatch(/^Failed query: .*\$1/);
      expect(error).toMatchObject({ cause: { message: "Connection terminated" } });
    }
  });
});
