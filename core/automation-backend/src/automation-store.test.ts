import { describe, it, expect, mock } from "bun:test";
import { createAutomationStore } from "./automation-store";

/**
 * Minimal valid definition JSON for rows returned by mocked queries
 * (`mapToAutomation` parses it).
 */
const DEFINITION = {
  name: "n",
  triggers: [{ event: "incident.incident.created" }],
  conditions: [],
  actions: [],
  mode: "single",
  concurrency_scope: "automation",
  max_runs: 10,
};

function row(overrides: Record<string, unknown>) {
  return {
    id: "a1",
    name: "A1",
    description: null,
    group: null,
    status: "enabled",
    definition: DEFINITION,
    managedBy: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("automation-store create", () => {
  it("persists the group column from the input", async () => {
    const values = mock((_v: Record<string, unknown>) => ({
      returning: mock(() => Promise.resolve([row({ group: "Alerting" })])),
    }));
    const db = { insert: mock(() => ({ values })) };
    const store = createAutomationStore(db as never);

    const result = await store.create({
      name: "A1",
      group: "Alerting",
      status: "enabled",
      definition: DEFINITION as never,
      runAs: "app-test",
    });

    const inserted = values.mock.calls[0]?.[0] as { group: string | null };
    expect(inserted.group).toBe("Alerting");
    expect(result.group).toBe("Alerting");
  });

  it("inserts null group when none is provided", async () => {
    const values = mock((_v: Record<string, unknown>) => ({
      returning: mock(() => Promise.resolve([row({ group: null })])),
    }));
    const db = { insert: mock(() => ({ values })) };
    const store = createAutomationStore(db as never);

    await store.create({
      name: "A1",
      status: "enabled",
      definition: DEFINITION as never,
      runAs: "app-test",
    });

    const inserted = values.mock.calls[0]?.[0] as { group: string | null };
    expect(inserted.group).toBeNull();
  });

  it("persists the origin marker and an unset service account (GitOps)", async () => {
    const values = mock((_v: Record<string, unknown>) => ({
      returning: mock(() => Promise.resolve([row({ managedBy: "gitops" })])),
    }));
    const db = { insert: mock(() => ({ values })) };
    const store = createAutomationStore(db as never);

    const result = await store.create({
      name: "A1",
      status: "enabled",
      definition: DEFINITION as never,
      runAs: null,
      managedBy: "gitops",
    });

    const inserted = values.mock.calls[0]?.[0] as {
      managedBy: string | null;
      runAsApplicationId: string | null;
    };
    expect(inserted.managedBy).toBe("gitops");
    expect(inserted.runAsApplicationId).toBeNull();
    expect(result.managedBy).toBe("gitops");
  });

  it("inserts a null origin marker for an API-created automation", async () => {
    const values = mock((_v: Record<string, unknown>) => ({
      returning: mock(() => Promise.resolve([row({})])),
    }));
    const db = { insert: mock(() => ({ values })) };
    const store = createAutomationStore(db as never);
    await store.create({
      name: "A1",
      status: "enabled",
      definition: DEFINITION as never,
      runAs: "app-test",
    });
    const inserted = values.mock.calls[0]?.[0] as { managedBy: string | null };
    expect(inserted.managedBy).toBeNull();
  });
});

describe("automation-store update set-builder", () => {
  function updateDb(returned: Record<string, unknown>) {
    // getById (select…limit) then update (set…where…returning).
    const select = mock(() => ({
      from: mock(() => ({
        where: mock(() => ({
          limit: mock(() => Promise.resolve([row({})])),
        })),
      })),
    }));
    const set = mock((_v: Record<string, unknown>) => ({
      where: mock(() => ({
        returning: mock(() => Promise.resolve([row(returned)])),
      })),
    }));
    const db = { select, update: mock(() => ({ set })) };
    return { db, set };
  }

  it("sets the group when a string is given", async () => {
    const { db, set } = updateDb({ group: "Networking" });
    const store = createAutomationStore(db as never);
    await store.update({ id: "a1", group: "Networking" });
    const patch = set.mock.calls[0]?.[0] as { group?: string | null };
    expect(patch.group).toBe("Networking");
  });

  it("clears the group when null is given", async () => {
    const { db, set } = updateDb({ group: null });
    const store = createAutomationStore(db as never);
    await store.update({ id: "a1", group: null });
    const patch = set.mock.calls[0]?.[0] as { group?: string | null };
    expect(patch.group).toBeNull();
  });

  it("sets the origin marker only when given", async () => {
    const { db, set } = updateDb({ managedBy: "gitops" });
    const store = createAutomationStore(db as never);
    await store.update({ id: "a1", managedBy: "gitops" });
    expect((set.mock.calls[0]?.[0] as { managedBy?: string }).managedBy).toBe("gitops");
    await store.update({ id: "a1", name: "renamed" });
    expect("managedBy" in (set.mock.calls[1]?.[0] ?? {})).toBe(false);
  });

  it("leaves the group untouched when omitted", async () => {
    const { db, set } = updateDb({ group: "Existing" });
    const store = createAutomationStore(db as never);
    await store.update({ id: "a1", name: "renamed" });
    const patch = set.mock.calls[0]?.[0] as { group?: string | null };
    expect("group" in patch).toBe(false);
  });
});

describe("automation-store listGroups", () => {
  it("returns the distinct non-null group values produced by the query", async () => {
    const where = mock(() => ({
      orderBy: mock(() =>
        Promise.resolve([{ group: "Alerting" }, { group: "Networking" }]),
      ),
    }));
    const db = {
      selectDistinct: mock(() => ({ from: mock(() => ({ where })) })),
    };
    const store = createAutomationStore(db as never);
    const groups = await store.listGroups();
    expect(groups).toEqual(["Alerting", "Networking"]);
  });

  it("filters out any null group that slips through", async () => {
    const where = mock(() => ({
      orderBy: mock(() =>
        Promise.resolve([{ group: "Alerting" }, { group: null }]),
      ),
    }));
    const db = {
      selectDistinct: mock(() => ({ from: mock(() => ({ where })) })),
    };
    const store = createAutomationStore(db as never);
    const groups = await store.listGroups();
    expect(groups).toEqual(["Alerting"]);
  });
});

describe("automation-store list query filter", () => {
  it("adds an escaped name/description ILIKE condition and returns the rows", async () => {
    const whereArgs: unknown[] = [];
    const rows = [row({ id: "a1", name: "Page on-call" })];
    const limit = mock(() => ({ offset: mock(() => Promise.resolve(rows)) }));
    const db = {
      select: mock((fields?: unknown) => ({
        from: mock(() => ({
          where: mock((cond: unknown) => {
            whereArgs.push(cond);
            return fields
              ? Promise.resolve([{ c: 1 }])
              : { orderBy: () => ({ limit }) };
          }),
        })),
      })),
    };
    const store = createAutomationStore(db as never);
    const result = await store.list({ query: "50%_off" });
    expect(result.total).toBe(1);
    expect(result.items.map((i) => i.id)).toEqual(["a1"]);
    // Both the page query and the count query received a condition.
    expect(whereArgs).toHaveLength(2);
    expect(whereArgs.every((c) => c !== undefined)).toBe(true);
  });

  it("restricts to the given ids, and an empty list matches nothing", async () => {
    const whereArgs: unknown[] = [];
    const rows = [row({ id: "a1", name: "Ran" })];
    const limit = mock(() => ({ offset: mock(() => Promise.resolve(rows)) }));
    const db = {
      select: mock((fields?: unknown) => ({
        from: mock(() => ({
          where: mock((cond: unknown) => {
            whereArgs.push(cond);
            return fields ? Promise.resolve([{ c: 1 }]) : { orderBy: () => ({ limit }) };
          }),
        })),
      })),
    };
    const store = createAutomationStore(db as never);
    const result = await store.list({ ids: ["a1"] });
    expect(result.items.map((i) => i.id)).toEqual(["a1"]);
    expect(whereArgs).toHaveLength(2);
    expect(whereArgs.every((c) => c !== undefined)).toBe(true);
    await store.list({ ids: [] });
    expect(whereArgs).toHaveLength(4);
  });
});

describe("automation-store reads", () => {
  const rows = [
    row({ id: "before-limits", definition: { ...DEFINITION, description: "x".repeat(200_000) } }),
    row({ id: "broken", name: "Broken", definition: { triggers: "?" } }),
    row({ id: "fine" }),
  ];
  function dbReturning() {
    const result = Object.assign(Promise.resolve(rows), {
      where: () => result,
      orderBy: () => result,
      limit: () => result,
      offset: () => result,
    });
    return { select: () => ({ from: () => result }) };
  }

  it("runs the automations from before a limit, and one broken row costs only itself", async () => {
    const warn = mock();
    const store = createAutomationStore(dbReturning() as never, { warn });
    const enabled = await store.listEnabled();
    expect(enabled.map(({ id }) => id)).toEqual(["before-limits", "fine"]);
    const triggered = await store.findEnabledByTriggerEvent("incident.incident.created");
    expect(triggered.map(({ id }) => id)).toEqual(["before-limits", "fine"]);
    expect(String(warn.mock.calls[0]?.[0])).toContain("Automation broken (Broken) is skipped");
  });
});
