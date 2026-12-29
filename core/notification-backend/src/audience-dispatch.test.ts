import { type NotificationAudienceEvent, type NotificationAudienceSink } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { deliverToAudienceSinksOnce, type AudienceDispatchClaims } from "./audience-dispatch";

/** Claims shared like the Postgres table: one set for every "pod". */
function sharedClaims(): Pick<AudienceDispatchClaims, "claim" | "release"> {
  const seen = new Set<string>();
  const keyOf = ({
    sinkId,
    idempotencyKey,
  }: {
    sinkId: string;
    idempotencyKey: string;
  }) => `${sinkId}|${idempotencyKey}`;
  return {
    claim: async (args) => {
      const key = keyOf(args);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
    release: async (args) => {
      seen.delete(keyOf(args));
    },
  };
}

function recordingSink(
  resourceType = "catalog.system",
): NotificationAudienceSink & { events: NotificationAudienceEvent[] } {
  const events: NotificationAudienceEvent[] = [];
  return {
    events,
    id: `test.${resourceType}`,
    resourceType,
    deliver: async ({ event }) => {
      events.push(event);
    },
  };
}

const event = { title: "Down", body: "", importance: "info" as const, sourcePluginId: "x" };
const affected = { about: [] };

describe("deliverToAudienceSinksOnce", () => {
  it("a retried dispatch with the same idempotency key reaches no sink twice, on any pod", async () => {
    const claims = sharedClaims();
    const sink = recordingSink();
    const logger = createMockLogger();
    const podA = await deliverToAudienceSinksOnce({
      sinks: [sink],
      event,
      affected,
      idempotencyKey: "evt-1",
      claims,
      logger,
    });
    const podB = await deliverToAudienceSinksOnce({
      sinks: [sink],
      event,
      affected,
      idempotencyKey: "evt-1",
      claims,
      logger,
    });
    expect([podA.delivered, podB.delivered]).toEqual([true, false]);
    expect(sink.events).toHaveLength(1);
  });

  it("tells a sink the status its own subjects report", async () => {
    const sink = recordingSink();
    await deliverToAudienceSinksOnce({
      sinks: [sink],
      event,
      affected: {
        about: [],
        subjects: [
          { kind: "catalog.system", id: "s1", status: "unhealthy" },
          { kind: "catalog.system", id: "s2" },
          { kind: "healthcheck.healthcheck", id: "c1", status: "degraded" },
        ],
      },
      idempotencyKey: undefined,
      claims: sharedClaims(),
      logger: createMockLogger(),
    });
    expect(sink.events[0]).toMatchObject({
      resourceIds: ["s1", "s2"],
      resourceStatuses: { s1: "unhealthy" },
    });
  });

  it("different keys and key-less calls all deliver", async () => {
    const claims = sharedClaims();
    const sink = recordingSink();
    const logger = createMockLogger();
    for (const idempotencyKey of ["a", "b", undefined, undefined]) {
      await deliverToAudienceSinksOnce({ sinks: [sink], event, affected, idempotencyKey, claims, logger });
    }
    expect(sink.events).toHaveLength(4);
  });

  it("a failed send is released, so a retry with the same key attempts it again", async () => {
    const claims = sharedClaims();
    const logger = createMockLogger();
    const events: NotificationAudienceEvent[] = [];
    let fail = true;
    const sink: NotificationAudienceSink = {
      id: "test.catalog.system",
      resourceType: "catalog.system",
      deliver: async ({ event: sinkEvent }) => {
        if (fail) throw new Error("smtp down");
        events.push(sinkEvent);
      },
    };
    const first = await deliverToAudienceSinksOnce({
      sinks: [sink],
      event,
      affected,
      idempotencyKey: "evt-1",
      claims,
      logger,
    });
    expect(first.delivered).toBe(true);
    // The failed sink is REPORTED (its claim was released) so the caller can
    // retry the fan-out instead of treating the send as done.
    expect(first.failed).toEqual(["test.catalog.system"]);
    expect(events).toHaveLength(0);

    fail = false;
    const retry = await deliverToAudienceSinksOnce({
      sinks: [sink],
      event,
      affected,
      idempotencyKey: "evt-1",
      claims,
      logger,
    });
    expect(retry.delivered).toBe(true);
    expect(retry.failed).toEqual([]);
    expect(events).toHaveLength(1);

    // Once delivered, a further retry is a no-op.
    const after = await deliverToAudienceSinksOnce({
      sinks: [sink],
      event,
      affected,
      idempotencyKey: "evt-1",
      claims,
      logger,
    });
    expect(after.delivered).toBe(false);
    expect(after.failed).toEqual([]);
    expect(events).toHaveLength(1);
  });

  it("per sink: a delivered sink is not resent while a failed sink is retried", async () => {
    const claims = sharedClaims();
    const logger = createMockLogger();
    const delivered = recordingSink("a.type");
    let fail = true;
    const flaky = recordingSink("b.type");
    flaky.deliver = async ({ event: sinkEvent }) => {
      if (fail) throw new Error("boom");
      flaky.events.push(sinkEvent);
    };

    const first = await deliverToAudienceSinksOnce({
      sinks: [delivered, flaky],
      event,
      affected,
      idempotencyKey: "evt-1",
      claims,
      logger,
    });
    expect(delivered.events).toHaveLength(1);
    expect(flaky.events).toHaveLength(0);
    // Only the sink whose send threw is reported, never the one that delivered.
    expect(first.failed).toEqual(["test.b.type"]);

    fail = false;
    const retry = await deliverToAudienceSinksOnce({
      sinks: [delivered, flaky],
      event,
      affected,
      idempotencyKey: "evt-1",
      claims,
      logger,
    });
    expect(delivered.events).toHaveLength(1);
    expect(flaky.events).toHaveLength(1);
    expect(retry.failed).toEqual([]);
  });

  it("a failing claim skips the sinks rather than risk a double send", async () => {
    const sink = recordingSink();
    const result = await deliverToAudienceSinksOnce({
      sinks: [sink],
      event,
      affected,
      idempotencyKey: "k",
      claims: {
        claim: async () => {
          throw new Error("db down");
        },
        release: async () => {},
      },
      logger: createMockLogger(),
    });
    expect(result.delivered).toBe(false);
    expect(sink.events).toHaveLength(0);
  });

  it("one failing sink does not stop the others", async () => {
    const good = recordingSink();
    const bad = {
      id: "test.throwing",
      deliver: async () => {
        throw new Error("smtp down");
      },
    } as unknown as NotificationAudienceSink;
    await deliverToAudienceSinksOnce({
      sinks: [bad, good],
      event,
      affected,
      idempotencyKey: "k",
      claims: sharedClaims(),
      logger: createMockLogger(),
    });
    expect(good.events).toHaveLength(1);
  });

  it("no sinks claims nothing", async () => {
    let claimed = 0;
    await deliverToAudienceSinksOnce({
      sinks: [],
      event,
      affected,
      idempotencyKey: "k",
      claims: {
        claim: async () => {
          claimed += 1;
          return true;
        },
        release: async () => {},
      },
      logger: createMockLogger(),
    });
    expect(claimed).toBe(0);
  });
});
