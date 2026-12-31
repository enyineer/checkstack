import { describe, expect, it } from "bun:test";
import { createRunStore } from "./run-state";

/**
 * The run store announces create / status changes of runs that carry a context
 * key (a system id), so the system hub can refresh a system's recent runs.
 */

function fakeDb({ contextKey }: { contextKey: string | null }) {
  const db = {
    transaction: (run: (tx: unknown) => unknown) => run(db),
    insert() {
      return {
        values(v: Record<string, unknown>) {
          return { returning: () => Promise.resolve([{ id: "run-1", ...v }]) };
        },
      };
    },
    update() {
      return {
        set() {
          return {
            where() {
              return {
                returning: () =>
                  Promise.resolve([{ contextKey, systemIds: ["sys-a", "sys-b"], automationId: "a", triggerEventId: "e" }]),
              };
            },
          };
        },
      };
    },
  };
  return db as unknown as Parameters<typeof createRunStore>[0];
}

const runInput = (contextKey: string | null) =>
  ({
    automationId: "a",
    triggerId: "t",
    triggerEventId: "e",
    triggerPayload: {},
    contextKey,
  }) as never;

describe("run store change announcements", () => {
  it("announces a created run with its context key", async () => {
    const seen: unknown[] = [];
    const store = createRunStore(
      fakeDb({ contextKey: null }),
      undefined,
      undefined,
      (change) => seen.push(change),
    );
    await store.createRun(runInput("sys-1"));
    expect(seen).toEqual([
      { runId: "run-1", automationId: "a", triggerEventId: "e", contextKey: "sys-1", systemIds: [], status: "running" },
    ]);
  });

  it("announces a status change using the stored context key", async () => {
    const seen: unknown[] = [];
    const store = createRunStore(
      fakeDb({ contextKey: "sys-2" }),
      undefined,
      undefined,
      (change) => seen.push(change),
    );
    await store.updateRunStatus("run-9", "success");
    expect(seen).toEqual([
      {
        runId: "run-9",
        automationId: "a",
        contextKey: "sys-2",
        systemIds: ["sys-a", "sys-b"],
        status: "success",
        errorMessage: null,
        triggerEventId: "e",
      },
    ]);
  });

  it("announces runs without a context key with a null key", async () => {
    const seen: unknown[] = [];
    const store = createRunStore(
      fakeDb({ contextKey: null }),
      undefined,
      undefined,
      (change) => seen.push(change),
    );
    await store.updateRunStatus("run-9", "failed", "boom");
    await store.createRun(runInput(null));
    expect(seen).toEqual([
      {
        runId: "run-9",
        automationId: "a",
        contextKey: null,
        systemIds: ["sys-a", "sys-b"],
        status: "failed",
        errorMessage: "boom",
        triggerEventId: "e",
      },
      { runId: "run-1", automationId: "a", triggerEventId: "e", contextKey: null, systemIds: [], status: "running" },
    ]);
  });

  it("a throwing listener never fails the write", async () => {
    const warnings: string[] = [];
    const store = createRunStore(
      fakeDb({ contextKey: "sys-3" }),
      { warn: (m: string) => warnings.push(m) } as never,
      undefined,
      () => {
        throw new Error("listener down");
      },
    );
    await store.updateRunStatus("run-9", "success");
    expect(warnings[0]).toContain("listener down");
  });
});
