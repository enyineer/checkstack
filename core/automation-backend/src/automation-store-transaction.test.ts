import { describe, expect, it } from "bun:test";
import { createAutomationStore } from "./automation-store";

const DEFINITION = {
  name: "n",
  triggers: [{ event: "incident.incident.created" }],
  conditions: [],
  actions: [],
  mode: "single",
  concurrency_scope: "automation",
  max_runs: 10,
};

const ROW = {
  id: "a1",
  name: "A1",
  description: null,
  group: null,
  status: "enabled",
  definition: DEFINITION,
  managedBy: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

/**
 * A fake db whose `transaction(cb)` runs `cb` on a recorded `tx`. Statements on
 * the outer db are logged as "db:*", on the tx as "tx:*", so a test can prove
 * the write ran on the transaction and the hook ran after it.
 */
function fakeDb() {
  const log: string[] = [];
  const chain = ({ scope, name }: { scope: string; name: string }) => ({
    values: () => ({
      returning: async () => {
        log.push(`${scope}:${name}`);
        return [ROW];
      },
    }),
    set: () => ({
      where: () => ({
        returning: async () => {
          log.push(`${scope}:${name}`);
          return [ROW];
        },
      }),
    }),
    where: async () => {
      log.push(`${scope}:${name}`);
    },
  });
  const make = (scope: string) => ({
    insert: () => chain({ scope, name: "insert" }),
    update: () => chain({ scope, name: "update" }),
    delete: () => chain({ scope, name: "delete" }),
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => [ROW] }),
      }),
    }),
  });
  const tx = make("tx");
  let outcome: "committed" | "rolled-back" | "none" = "none";
  const db = {
    ...make("db"),
    transaction: async (run: (t: typeof tx) => Promise<unknown>) => {
      try {
        const out = await run(tx);
        outcome = "committed";
        return out;
      } catch (error) {
        outcome = "rolled-back";
        throw error;
      }
    },
  };
  return { db, tx, log, outcome: () => outcome };
}

const INPUT = {
  name: "A1",
  status: "enabled" as const,
  definition: DEFINITION as never,
  runAs: null,
};

describe("automation store: hooks run in the write's transaction", () => {
  it("create: the insert runs on tx and onWritten gets the SAME tx, last", async () => {
    const { db, tx, log } = fakeDb();
    let seen: unknown;
    const created = await createAutomationStore(db as never).create(INPUT, {
      onWritten: async ({ tx: given, automation }) => {
        seen = given;
        expect(automation.id).toBe("a1");
        log.push("hook");
      },
    });
    expect(created.id).toBe("a1");
    expect(seen).toBe(tx);
    expect(log).toEqual(["tx:insert", "hook"]);
  });

  it("create without a hook skips the transaction entirely", async () => {
    const { db, log } = fakeDb();
    await createAutomationStore(db as never).create(INPUT);
    expect(log).toEqual(["db:insert"]);
  });

  it("update: write on tx, hook on the same tx, last", async () => {
    const { db, tx, log } = fakeDb();
    let seen: unknown;
    await createAutomationStore(db as never).update(
      { id: "a1", name: "B" },
      {
        onWritten: async ({ tx: given }) => {
          seen = given;
          log.push("hook");
        },
      },
    );
    expect(seen).toBe(tx);
    expect(log).toEqual(["tx:update", "hook"]);
  });

  it("toggle: write on tx, hook on the same tx, last", async () => {
    const { db, tx, log } = fakeDb();
    let seen: unknown;
    await createAutomationStore(db as never).toggle("a1", false, {
      onWritten: async ({ tx: given }) => {
        seen = given;
        log.push("hook");
      },
    });
    expect(seen).toBe(tx);
    expect(log).toEqual(["tx:update", "hook"]);
  });

  it("delete: write on tx, hook on the same tx, last", async () => {
    const { db, tx, log } = fakeDb();
    let seen: unknown;
    await createAutomationStore(db as never).delete("a1", {
      onRemoved: async ({ tx: given }) => {
        seen = given;
        log.push("hook");
      },
    });
    expect(seen).toBe(tx);
    expect(log).toEqual(["tx:delete", "hook"]);
  });

  it("a failing hook rolls the transaction back and rejects", async () => {
    const { db, outcome } = fakeDb();
    await expect(
      createAutomationStore(db as never).create(INPUT, {
        onWritten: async () => {
          throw new Error("outbox down");
        },
      }),
    ).rejects.toThrow("outbox down");
    expect(outcome()).toBe("rolled-back");
  });
});
