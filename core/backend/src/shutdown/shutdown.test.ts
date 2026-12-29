import type { CleanupHandler } from "@checkstack/backend-api";
import { describe, expect, it } from "bun:test";
import type { ShutdownHook } from "@checkstack/backend-api";
import { createShutdownCoordinator, parseShutdownTimeoutMs } from "./coordinator";
import { waitForDrain } from "./drain";
import { runPluginShutdown } from "./plugin-shutdown";
import { createFakeClock } from "./fake-clock";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

/** A promise that never settles: simulates a hung hook. */
const hang = () => new Promise<void>(() => {});

describe("runPluginShutdown", () => {
  it("runs hooks in reverse dependency order, LIFO per plugin, then cleanups", async () => {
    const calls: string[] = [];
    const hook = (name: string): ShutdownHook => ({
      name,
      run: async () => void calls.push(name),
    });
    const hooks = new Map<string, ShutdownHook[]>([
      ["a", [hook("a1")]],
      ["b", [hook("b1"), hook("b2")]],
      ["c", [hook("c1")]],
    ]);
    const cleanups = new Map<string, CleanupHandler[]>([
      ["b", [{ name: "b-cleanup", run: async () => void calls.push("b-cleanup") }]],
    ]);

    await runPluginShutdown({
      // c depends on b depends on a
      initOrder: ["a", "b", "c"],
      hooks,
      cleanups,
      clock: createFakeClock(),
      logger: silentLogger,
    });

    expect(calls).toEqual(["c1", "b2", "b1", "b-cleanup", "a1"]);
  });

  it("tells a cleanup handler it runs because of a shutdown", async () => {
    const reasons: string[] = [];
    await runPluginShutdown({
      initOrder: ["a"],
      hooks: new Map(),
      cleanups: new Map<string, CleanupHandler[]>([
        ["a", [{ name: "r", run: async ({ reason }) => void reasons.push(reason) }]],
      ]),
      clock: createFakeClock(),
      logger: silentLogger,
    });
    expect(reasons).toEqual(["shutdown"]);
  });

  it("runs plugins unknown to the init order first", async () => {
    const calls: string[] = [];
    await runPluginShutdown({
      initOrder: ["a"],
      hooks: new Map([
        ["a", [{ name: "a", run: async () => void calls.push("a") }]],
        ["late", [{ name: "late", run: async () => void calls.push("late") }]],
      ]),
      cleanups: new Map(),
      clock: createFakeClock(),
      logger: silentLogger,
    });
    expect(calls).toEqual(["late", "a"]);
  });

  it("isolates errors: a throwing hook does not block the others", async () => {
    const calls: string[] = [];
    const result = await runPluginShutdown({
      initOrder: ["a", "b"],
      hooks: new Map([
        ["a", [{ name: "a", run: async () => void calls.push("a") }]],
        [
          "b",
          [
            {
              name: "b",
              run: async () => {
                throw new Error("boom");
              },
            },
          ],
        ],
      ]),
      cleanups: new Map(),
      clock: createFakeClock(),
      logger: silentLogger,
    });
    expect(calls).toEqual(["a"]);
    expect(result).toMatchObject({ ran: 2, failed: 1, timedOut: 0 });
  });

  it("times out a hung hook per hook and continues, aborting its signal", async () => {
    const clock = createFakeClock();
    const calls: string[] = [];
    let aborted = false;
    const promise = runPluginShutdown({
      initOrder: ["a", "b"],
      hooks: new Map<string, ShutdownHook[]>([
        ["a", [{ name: "a", run: async () => void calls.push("a") }]],
        [
          "b",
          [
            {
              name: "b",
              timeoutMs: 1000,
              run: ({ signal }) => {
                signal.addEventListener("abort", () => (aborted = true));
                return hang();
              },
            },
          ],
        ],
      ]),
      cleanups: new Map(),
      clock,
      logger: silentLogger,
    });
    await clock.advance(1000);
    const result = await promise;
    expect(aborted).toBe(true);
    expect(calls).toEqual(["a"]);
    expect(result.timedOut).toBe(1);
  });

  it("runs each hook at most once across repeated invocations", async () => {
    let count = 0;
    const hooks = new Map<string, ShutdownHook[]>([
      ["a", [{ name: "a", run: async () => void count++ }]],
    ]);
    const cleanups = new Map<string, CleanupHandler[]>([
      ["a", [{ name: "a", run: async () => void count++ }]],
    ]);
    const args = {
      initOrder: ["a"],
      hooks,
      cleanups,
      clock: createFakeClock(),
      logger: silentLogger,
    };
    await runPluginShutdown(args);
    await runPluginShutdown(args);
    expect(count).toBe(2);
    expect(hooks.size).toBe(0);
    expect(cleanups.size).toBe(0);
  });

  it("skips remaining hooks once the phase budget is exhausted", async () => {
    const clock = createFakeClock();
    const calls: string[] = [];
    const result = await runPluginShutdown({
      initOrder: ["a"],
      hooks: new Map([
        ["a", [{ name: "a", run: async () => void calls.push("a") }]],
      ]),
      cleanups: new Map(),
      phaseDeadline: -1,
      clock,
      logger: silentLogger,
    });
    expect(calls).toEqual([]);
    expect(result.skipped).toBe(1);
  });
});

describe("runPluginShutdown phases", () => {
  it("runs quiesce hooks first (dependents first), then flush hooks and cleanups, each once", async () => {
    const calls: string[] = [];
    const hooks = new Map<string, ShutdownHook[]>([
      [
        "a",
        [
          { name: "a-flush", run: async () => void calls.push("a-flush") },
          {
            name: "a-quiesce",
            phase: "quiesce",
            run: async () => void calls.push("a-quiesce"),
          },
        ],
      ],
      [
        "b",
        [
          {
            name: "b-quiesce",
            phase: "quiesce",
            run: async () => void calls.push("b-quiesce"),
          },
        ],
      ],
    ]);
    const cleanups = new Map<string, CleanupHandler[]>([
      ["a", [{ name: "a-cleanup", run: async () => void calls.push("a-cleanup") }]],
    ]);
    const args = {
      initOrder: ["a", "b"],
      hooks,
      cleanups,
      clock: createFakeClock(),
      logger: silentLogger,
    };

    const quiesced = await runPluginShutdown({ ...args, phase: "quiesce" });
    expect(calls).toEqual(["b-quiesce", "a-quiesce"]);
    expect(quiesced.ran).toBe(2);
    // The flush hook and the cleanup are untouched by the quiesce pass.
    expect(hooks.get("a")?.map((hook) => hook.name)).toEqual(["a-flush"]);
    expect(cleanups.size).toBe(1);

    await runPluginShutdown(args);
    expect(calls).toEqual(["b-quiesce", "a-quiesce", "a-flush", "a-cleanup"]);
  });
});

describe("createShutdownCoordinator", () => {
  const setup = ({
    steps,
    globalTimeoutMs = 25_000,
  }: {
    steps: Parameters<typeof createShutdownCoordinator>[0]["steps"];
    globalTimeoutMs?: number;
  }) => {
    const clock = createFakeClock();
    const exits: number[] = [];
    const coordinator = createShutdownCoordinator({
      steps,
      globalTimeoutMs,
      exit: (code) => exits.push(code),
      logger: silentLogger,
      clock,
    });
    return { clock, exits, coordinator };
  };

  it("runs steps sequentially in order and exits 0", async () => {
    const calls: string[] = [];
    const { coordinator, exits } = setup({
      steps: [
        { name: "one", run: async () => void calls.push("one") },
        { name: "two", run: async () => void calls.push("two") },
      ],
    });
    coordinator.handleSignal("SIGTERM");
    expect(coordinator.isShuttingDown()).toBe(true);
    expect(await coordinator.finished).toBe(0);
    expect(calls).toEqual(["one", "two"]);
    expect(exits).toEqual([0]);
  });

  it("runs the steps after a fatal error too, and exits 1", async () => {
    const calls: string[] = [];
    const { coordinator, exits } = setup({
      steps: [{ name: "one", run: async () => void calls.push("one") }],
    });
    coordinator.handleFatalError();
    coordinator.handleFatalError();
    expect(coordinator.isShuttingDown()).toBe(true);
    expect(await coordinator.finished).toBe(1);
    expect(calls).toEqual(["one"]);
    expect(exits).toEqual([1]);
  });

  it("continues after a failing step and after a timed-out step", async () => {
    const calls: string[] = [];
    const { coordinator, clock } = setup({
      steps: [
        {
          name: "fails",
          run: async () => {
            throw new Error("x");
          },
        },
        { name: "hangs", timeoutMs: 100, run: hang },
        { name: "last", run: async () => void calls.push("last") },
      ],
    });
    coordinator.handleSignal("SIGTERM");
    await clock.advance(100);
    expect(await coordinator.finished).toBe(0);
    expect(calls).toEqual(["last"]);
  });

  it("starts the shutdown only once and forces exit(1) on the second signal", async () => {
    let started = 0;
    const { coordinator, exits } = setup({
      steps: [{ name: "slow", run: () => (started++, hang()) }],
    });
    coordinator.handleSignal("SIGTERM");
    coordinator.handleSignal("SIGTERM");
    expect(started).toBe(1);
    expect(exits).toEqual([1]);
    expect(await coordinator.finished).toBe(1);
  });

  it("forces exit(1) when the global timeout elapses", async () => {
    const { coordinator, clock, exits } = setup({
      steps: [{ name: "slow", timeoutMs: 999_999, run: hang }],
      globalTimeoutMs: 5000,
    });
    coordinator.handleSignal("SIGINT");
    await clock.advance(5000);
    expect(await coordinator.finished).toBe(1);
    expect(exits).toEqual([1]);
  });

  it("does not exit twice when the global timer fires after completion", async () => {
    const { coordinator, clock, exits } = setup({
      steps: [{ name: "quick", run: async () => {} }],
      globalTimeoutMs: 5000,
    });
    coordinator.handleSignal("SIGTERM");
    await coordinator.finished;
    await clock.advance(10_000);
    expect(exits).toEqual([0]);
  });
});

describe("waitForDrain", () => {
  it("resolves 0 once pending reaches zero", async () => {
    const clock = createFakeClock();
    let pending = 2;
    const promise = waitForDrain({
      getPending: () => pending,
      timeoutMs: 1000,
      clock,
    });
    await clock.advance(100);
    pending = 0;
    await clock.advance(100);
    expect(await promise).toBe(0);
  });

  it("gives up at the timeout and reports what is still pending", async () => {
    const clock = createFakeClock();
    const promise = waitForDrain({
      getPending: () => 3,
      timeoutMs: 300,
      clock,
    });
    await clock.advance(400);
    expect(await promise).toBe(3);
  });
});

describe("parseShutdownTimeoutMs", () => {
  it("uses the value, else the 25s default", () => {
    expect(parseShutdownTimeoutMs({ raw: "12000" })).toBe(12_000);
    expect(parseShutdownTimeoutMs({ raw: undefined })).toBe(25_000);
    expect(parseShutdownTimeoutMs({ raw: "abc" })).toBe(25_000);
    expect(parseShutdownTimeoutMs({ raw: "-5" })).toBe(25_000);
  });
});
