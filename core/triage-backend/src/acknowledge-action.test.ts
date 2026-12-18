import { describe, expect, it } from "bun:test";
import { ORPCError } from "@orpc/server";
import type { RpcClient } from "@checkstack/backend-api";
import { TriageApi } from "@checkstack/triage-common";
import { createTriageAcknowledgeAction } from "./acknowledge-action";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const SYS_A = "11111111-1111-4111-8111-111111111111";
const SYS_B = "22222222-2222-4222-8222-222222222222";

function clientWith({
  acknowledgeSystem,
}: {
  acknowledgeSystem: (input: { systemId: string }) => Promise<unknown>;
}): RpcClient {
  return stubRpcClient({
    forPlugin: (api: unknown) => {
      expect(api).toBe(TriageApi);
      return { acknowledgeSystem };
    },
  });
}

const logger = {} as never;

describe("triage.acknowledge action", () => {
  const action = createTriageAcknowledgeAction();

  it("validates params", () => {
    expect(action.params.schema.safeParse({ systemIds: [] }).success).toBe(false);
    expect(action.params.schema.safeParse({ systemIds: [""] }).success).toBe(
      false,
    );
    expect(
      action.params.schema.safeParse({ systemIds: [SYS_A] }).success,
    ).toBe(true);
  });

  it("acknowledges every system through the user's client", async () => {
    const calls: string[] = [];
    const result = await action.execute({
      params: { systemIds: [SYS_A, SYS_B] },
      userId: "u1",
      logger,
      rpcClient: clientWith({
        acknowledgeSystem: async ({ systemId }) => {
          calls.push(systemId);
        },
      }),
    });
    expect(calls).toEqual([SYS_A, SYS_B]);
    expect(result.status).toBe("done");
    expect(result.message).toContain("2 systems");
  });

  it("skips systems the user cannot access and reports it", async () => {
    const result = await action.execute({
      params: { systemIds: [SYS_A, SYS_B] },
      userId: "u1",
      logger,
      rpcClient: clientWith({
        acknowledgeSystem: async ({ systemId }) => {
          if (systemId === SYS_B) throw new ORPCError("FORBIDDEN");
        },
      }),
    });
    expect(result.message).toContain("1 system skipped");
  });

  it("is FORBIDDEN when every system refuses (team access enforced by the procedure)", async () => {
    let caught: unknown;
    try {
      await action.execute({
        params: { systemIds: [SYS_A] },
        userId: "u1",
        logger,
        rpcClient: clientWith({
          acknowledgeSystem: async () => {
            throw new ORPCError("FORBIDDEN");
          },
        }),
      });
    } catch (error) {
      caught = error;
    }
    expect((caught as ORPCError<string, unknown>).code).toBe("FORBIDDEN");
  });

  it("propagates unexpected errors", async () => {
    let caught: unknown;
    try {
      await action.execute({
        params: { systemIds: [SYS_A] },
        userId: "u1",
        logger,
        rpcClient: clientWith({
          acknowledgeSystem: async () => {
            throw new Error("db down");
          },
        }),
      });
    } catch (error) {
      caught = error;
    }
    expect((caught as Error).message).toBe("db down");
  });
});
