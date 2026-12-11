import { describe, expect, it, mock } from "bun:test";
import { catalogEnvironmentExists } from "./environment-exists";

function clientWith({ environment }: { environment: { id: string } | null }) {
  const getEnvironment = mock(async () => environment);
  return { client: { getEnvironment } as never, getEnvironment };
}

describe("catalogEnvironmentExists", () => {
  it("is true for an environment the catalog returns", async () => {
    const { client, getEnvironment } = clientWith({ environment: { id: "e1" } });
    expect(await catalogEnvironmentExists({ client })("e1")).toBe(true);
    expect(getEnvironment).toHaveBeenCalledWith({ environmentId: "e1" });
  });

  it("is false when the catalog returns nothing", async () => {
    const { client } = clientWith({ environment: null });
    expect(await catalogEnvironmentExists({ client })("gone")).toBe(false);
  });

  it("accepts any id without a client", async () => {
    expect(await catalogEnvironmentExists({ client: undefined })("anything")).toBe(true);
  });
});
