import { describe, it, expect, mock } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { catalogEnvironmentExists } from "@checkstack/catalog-common";
import { createEnvironmentValidator } from "@checkstack/telemetry-backend-api";
import { createMetricstreamService } from "./service";

function validatorWith({ environment }: { environment: { id: string } | null }) {
  const getEnvironment = mock(async () => environment);
  return createEnvironmentValidator({
    environmentExists: catalogEnvironmentExists({ client: { getEnvironment } as never }),
  });
}

describe("metricstream environment gate", () => {

  it("createStream refuses an unknown environment before writing", async () => {
    const service = createMetricstreamService({
      db: {} as never,
      storage: {} as never,
      logger: createMockLogger(),
      validateEnvironment: validatorWith({ environment: null }),
    });
    await expect(
      service.createStream({ name: "X", environmentId: "gone" }, { emitHook: async () => {} }),
    ).rejects.toThrow(/This environment does not exist/);
  });
});
