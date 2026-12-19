/**
 * Behaviour tests for the built-in `time.cron` and `time.interval` triggers.
 *
 * Each test exercises one factory, fakes out the queue, runs setup() to
 * register a fire-callback in the module-scoped tick map, and then either
 * (a) inspects the queue arguments, or (b) plays a tick through the recorded
 * callback to verify the fire behaviour.
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import type { QueueManager } from "@checkstack/queue-api";
import { createMockLogger } from "@checkstack/test-utils-backend";

import {
  _resetBuiltinTriggerTickHandlersForTests,
  BUILTIN_TRIGGER_QUEUE,
  createTimeCronTrigger,
  createTimeIntervalTrigger,
  runBuiltinTriggerTick,
  type BuiltinTriggerTickPayload,
} from "./builtin-triggers";

interface FakeJob {
  id: string;
  data: BuiltinTriggerTickPayload;
  timestamp: Date;
}

function tick(jobId: string): FakeJob {
  return {
    id: jobId,
    data: { jobId },
    timestamp: new Date(),
  };
}

const logger = createMockLogger() as Logger;

interface QueueFixture {
  queueManager: QueueManager;
  scheduleMock: ReturnType<typeof mock>;
  cancelMock: ReturnType<typeof mock>;
  consumeMock: ReturnType<typeof mock>;
  /** Last consumer registered via `queue.consume`. */
  consumer?: (job: FakeJob) => Promise<void>;
}

function makeQueueFixture(): QueueFixture {
  const fixture: QueueFixture = {
    queueManager: undefined as never,
    scheduleMock: mock(
      async ({ options }: { data: unknown; options: { jobId: string } }) =>
        options.jobId,
    ),
    cancelMock: mock(async (_args: { jobId: string }) => undefined),
    consumeMock: mock(async () => undefined),
  };
  fixture.consumeMock = mock(
    async ({
      consumer,
    }: {
      consumer: (job: FakeJob) => Promise<void>;
    }) => {
      fixture.consumer = consumer;
    },
  );
  const queue = {
    scheduleRecurring: fixture.scheduleMock,
    cancelRecurring: fixture.cancelMock,
    consume: fixture.consumeMock,
  };
  fixture.queueManager = {
    getQueue: () => queue,
  } as unknown as QueueManager;
  return fixture;
}

beforeEach(() => {
  _resetBuiltinTriggerTickHandlersForTests();
});

describe("automation.cron", () => {
  it("schedules a recurring cron job and fires on each tick", async () => {
    const fx = makeQueueFixture();
    fx.consumer = (job) => runBuiltinTriggerTick({ data: job.data, logger });
    const fired: Array<{ firedAt: string }> = [];
    const fire = mock(async (payload: unknown) => {
      fired.push(payload as { firedAt: string });
    });

    const trigger = createTimeCronTrigger({ queueManager: fx.queueManager });
    const teardown = await trigger.setup!({
      config: { cronPattern: "*/5 * * * *" },
      identity: { automationId: "auto-1", triggerId: "t-1" },
      fire,
      logger,
    });

    expect(fx.scheduleMock).toHaveBeenCalledTimes(1);
    const [{ data: scheduleData, options: scheduleOptions }] = fx.scheduleMock
      .mock.calls[0] as [
      {
        data: BuiltinTriggerTickPayload;
        options: { jobId: string; cronPattern?: string };
      },
    ];
    expect(scheduleData.jobId).toBe("builtin:cron:auto-1:t-1");
    expect(scheduleOptions.cronPattern).toBe("*/5 * * * *");

    // The consumer was registered first; play a tick through it and
    // confirm the fire-callback ran.
    expect(fx.consumer).toBeDefined();
    await fx.consumer!(tick("builtin:cron:auto-1:t-1"));
    expect(fire).toHaveBeenCalledTimes(1);
    expect(fired[0]?.firedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // Teardown cancels the recurring job + drops the handler.
    await teardown();
    expect(fx.cancelMock).toHaveBeenCalledWith({
      jobId: "builtin:cron:auto-1:t-1",
    });
    await fx.consumer!(tick("builtin:cron:auto-1:t-1"));
    // No additional fire after teardown — handler was removed.
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("scopes the jobId by (automationId, triggerId)", async () => {
    const fx = makeQueueFixture();
    const trigger = createTimeCronTrigger({ queueManager: fx.queueManager });
    const teardownA = await trigger.setup!({
      config: { cronPattern: "0 * * * *" },
      identity: { automationId: "auto-A", triggerId: "x" },
      fire: mock(async () => {}),
      logger,
    });
    const teardownB = await trigger.setup!({
      config: { cronPattern: "0 * * * *" },
      identity: { automationId: "auto-B", triggerId: "x" },
      fire: mock(async () => {}),
      logger,
    });
    const jobIds = fx.scheduleMock.mock.calls.map(
      (c) => (c[0] as { options: { jobId: string } }).options.jobId,
    );
    expect(jobIds).toContain("builtin:cron:auto-A:x");
    expect(jobIds).toContain("builtin:cron:auto-B:x");
    await teardownA();
    await teardownB();
  });
});

describe("automation.interval", () => {
  it("schedules a recurring interval job with a startDelay equal to the interval", async () => {
    const fx = makeQueueFixture();
    fx.consumer = (job) => runBuiltinTriggerTick({ data: job.data, logger });
    const fire = mock(async (_payload: unknown) => {});

    const trigger = createTimeIntervalTrigger({
      queueManager: fx.queueManager,
    });
    const teardown = await trigger.setup!({
      config: { intervalSeconds: 30 },
      identity: { automationId: "auto-1", triggerId: "t-1" },
      fire,
      logger,
    });

    const [{ options: scheduleOptions }] = fx.scheduleMock.mock.calls[0] as [
      {
        options: { jobId: string; intervalSeconds?: number; startDelay?: number };
      },
    ];
    expect(scheduleOptions.intervalSeconds).toBe(30);
    expect(scheduleOptions.startDelay).toBe(30);

    await fx.consumer!(tick("builtin:interval:auto-1:t-1"));
    expect(fire).toHaveBeenCalledTimes(1);

    await teardown();
  });
});

// The polling `template` trigger was removed in the reactive engine
// (reactive automation engine §7); its cases are covered reactively by the
// numeric_state / state triggers + conditions. Its behaviour tests were
// removed with it.

describe("builtin trigger consumer", () => {
  it("logs but does not throw when a tick arrives without a registered handler", async () => {
    const fx = makeQueueFixture();
    fx.consumer = (job) => runBuiltinTriggerTick({ data: job.data, logger });
    await expect(
      fx.consumer!(tick("builtin:cron:unregistered:nope")),
    ).resolves.toBeUndefined();
  });

  it("uses the shared queue name", () => {
    expect(BUILTIN_TRIGGER_QUEUE).toBe("automation-builtin-triggers");
  });
});
