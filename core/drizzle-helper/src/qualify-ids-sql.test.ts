import { describe, expect, it } from "bun:test";
import { qualifyIdsSql } from "./qualify-ids-sql";

describe("qualifyIdsSql", () => {
  it("rewrites a text column per mapping, separated by breakpoints", () => {
    expect(
      qualifyIdsSql({
        schema: "plugin_queue",
        table: "settings",
        column: "backend",
        mapping: [
          { from: "memory", to: "queue-memory.memory" },
          { from: "bullmq", to: "queue-bullmq.bullmq" },
        ],
      }),
    ).toBe(
      `UPDATE "plugin_queue"."settings" SET "backend" = 'queue-memory.memory' WHERE "backend" = 'memory';\n--> statement-breakpoint\nUPDATE "plugin_queue"."settings" SET "backend" = 'queue-bullmq.bullmq' WHERE "backend" = 'bullmq';`,
    );
  });

  it("rewrites a key inside a jsonb column", () => {
    expect(
      qualifyIdsSql({
        table: "t",
        column: "payload",
        jsonKey: "kind",
        mapping: [{ from: "a", to: "p.a" }],
      }),
    ).toContain(`jsonb_set("payload", ARRAY['kind'], to_jsonb('p.a'::text))`);
  });

  it("escapes literals and rejects unsafe identifiers", () => {
    expect(
      qualifyIdsSql({
        table: "t",
        column: "c",
        mapping: [{ from: "o'x", to: "p.o" }],
      }),
    ).toContain(`'o''x'`);
    expect(() =>
      qualifyIdsSql({ table: "t; DROP", column: "c", mapping: [] }),
    ).toThrow();
  });
});
