import { describe, it, expect, mock } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createCatalogEnvironmentValidator } from "./environment-check";
import { createMetricstreamService } from "./service";

function rpcWith({ environment }: { environment: { id: string } | null }) {
  const getEnvironment = mock(async () => environment);
  return {
    rpcClient: { forPlugin: () => ({ getEnvironment }) } as never,
    getEnvironment,
  };
}

describe("metricstream environment gate", () => {
  it("accepts an environment the catalog returns", async () => {
    const { rpcClient, getEnvironment } = rpcWith({ environment: { id: "e1" } });
    const validate = createCatalogEnvironmentValidator({ rpcClient });
    await validate({ environmentId: "e1" });
    expect(getEnvironment).toHaveBeenCalledWith({ environmentId: "e1" });
  });

  it("rejects when the catalog returns nothing, and skips the call for no environment", async () => {
    const { rpcClient, getEnvironment } = rpcWith({ environment: null });
    const validate = createCatalogEnvironmentValidator({ rpcClient });
    await expect(validate({ environmentId: "gone" })).rejects.toThrow(
      /Unknown environment "gone"/,
    );
    getEnvironment.mockClear();
    await validate({ environmentId: null });
    await validate({ environmentId: undefined });
    expect(getEnvironment).not.toHaveBeenCalled();
  });

  it("accepts any id when no rpc client is wired", async () => {
    await createCatalogEnvironmentValidator({ rpcClient: undefined })({
      environmentId: "anything",
    });
  });

  it("createStream refuses an unknown environment before writing", async () => {
    const { rpcClient } = rpcWith({ environment: null });
    const service = createMetricstreamService({
      db: {} as never,
      storage: {} as never,
      logger: createMockLogger(),
      validateEnvironment: createCatalogEnvironmentValidator({ rpcClient }),
    });
    await expect(
      service.createStream({ name: "X", environmentId: "gone" }),
    ).rejects.toThrow(/Unknown environment/);
  });
});
