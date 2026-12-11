import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { deliverToAudienceSinksOnce, type AudienceDispatchClaims } from "./audience-dispatch";
import type { NotificationAudienceEvent, NotificationAudienceSink } from "./audience";

/** Claims shared like the Postgres table: one set for every "pod". */
function sharedClaims(): Pick<AudienceDispatchClaims, "claim"> {
  const seen = new Set<string>();
  return {
    claim: async ({ idempotencyKey }) => {
      if (seen.has(idempotencyKey)) return false;
      seen.add(idempotencyKey);
      return true;
    },
  };
}

function recordingSink(): NotificationAudienceSink & { events: NotificationAudienceEvent[] } {
  const events: NotificationAudienceEvent[] = [];
  return {
    events,
    resourceType: "catalog.system",
    deliver: async (event) => {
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

  it("different keys and key-less calls all deliver", async () => {
    const claims = sharedClaims();
    const sink = recordingSink();
    const logger = createMockLogger();
    for (const idempotencyKey of ["a", "b", undefined, undefined]) {
      await deliverToAudienceSinksOnce({ sinks: [sink], event, affected, idempotencyKey, claims, logger });
    }
    expect(sink.events).toHaveLength(4);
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
      },
      logger: createMockLogger(),
    });
    expect(result.delivered).toBe(false);
    expect(sink.events).toHaveLength(0);
  });

  it("one failing sink does not stop the others", async () => {
    const good = recordingSink();
    const bad = {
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
      },
      logger: createMockLogger(),
    });
    expect(claimed).toBe(0);
  });
});
