import { describe, it, expect } from "bun:test";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { assembleThreads, getUserNotificationThreads } from "./service";

type Row = typeof schema.notifications.$inferSelect;

function row({ id, key, at, read = false }: { id: string; key: string | null; at: number; read?: boolean }): Row {
  return {
    id,
    userId: "u1",
    title: `t-${id}`,
    body: "b",
    action: null,
    importance: "info",
    isRead: read,
    collapseKey: key,
    subjects: null,
    details: null,
    idempotencyKey: null,
    createdAt: new Date(at),
  };
}

describe("assembleThreads", () => {
  it("keeps the page order and sorts members newest first", () => {
    const threads = assembleThreads({
      pageRows: [
        { key: "incident.1", count: 3, unreadCount: 2 },
        { key: "solo-id", count: 1, unreadCount: 0 },
      ],
      memberRows: [
        { threadKey: "incident.1", row: row({ id: "a", key: "incident.1", at: 1000 }) },
        { threadKey: "solo-id", row: row({ id: "solo-id", key: null, at: 500, read: true }) },
        { threadKey: "incident.1", row: row({ id: "c", key: "incident.1", at: 3000 }) },
        { threadKey: "incident.1", row: row({ id: "b", key: "incident.1", at: 2000 }) },
      ],
    });
    expect(threads.map((t) => t.key)).toEqual(["incident.1", "solo-id"]);
    expect(threads[0]!.members.map((m) => m.id)).toEqual(["c", "b", "a"]);
    expect(threads[0]!.count).toBe(3);
    expect(threads[0]!.unreadCount).toBe(2);
  });

  it("reports the true count even when members are capped", () => {
    const threads = assembleThreads({
      pageRows: [{ key: "k", count: 140, unreadCount: 140 }],
      memberRows: [{ threadKey: "k", row: row({ id: "x", key: "k", at: 1 }) }],
    });
    expect(threads[0]!.count).toBe(140);
    expect(threads[0]!.members).toHaveLength(1);
  });

  it("skips a thread whose members vanished between the two reads", () => {
    expect(
      assembleThreads({ pageRows: [{ key: "gone", count: 1, unreadCount: 1 }], memberRows: [] }),
    ).toEqual([]);
  });
});

describe("getUserNotificationThreads SQL", () => {
  it("paginates over grouped threads in SQL with a windowed member read (no per-thread queries)", async () => {
    const queries: string[] = [];
    let call = 0;
    const client = {
      query: async ({ text }: { text: string }) => {
        queries.push(text);
        call++;
        // 1: grouped page (array row mode), 2: distinct-thread count, 3: members
        if (call === 1) return { rows: [["k1", 3, 1]], fields: [], rowCount: 1 };
        if (call === 2) return { rows: [[150]], fields: [], rowCount: 1 };
        return { rows: [], fields: [], rowCount: 0 };
      },
    };
    const db = drizzle({ client: client as never, schema });
    const result = await getUserNotificationThreads(db as never, "u1", {
      limit: 20,
      offset: 40,
      unreadOnly: true,
    });
    expect(result.total).toBe(150);
    expect(queries).toHaveLength(3);
    expect(queries[0]).toContain("group by");
    expect(queries[0]).toContain("limit");
    expect(queries[0]).toContain("offset");
    expect(queries[0]).toContain("is_read");
    expect(queries[1]).toContain("count(distinct");
    expect(queries[2]).toContain("row_number() over (partition by");
  });
});
