import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DEFAULT_NOTIFICATION_POLICY } from "@checkstack/healthcheck-common";
import { createHealthCheckWriteService } from "./service";

type FactoryArgs = Parameters<typeof createHealthCheckWriteService>[0];

describe("createHealthCheckWriteService", () => {
  it("resolves platform notification defaults through settings, like the router", async () => {
    const saved = {
      ...DEFAULT_NOTIFICATION_POLICY,
      suppressDeEscalations: !DEFAULT_NOTIFICATION_POLICY.suppressDeEscalations,
    };
    const settings = { get: async () => saved, set: async () => {} };
    const service = createHealthCheckWriteService({
      database: {} as FactoryArgs["database"],
      registry: {} as FactoryArgs["registry"],
      collectorRegistry: {} as FactoryArgs["collectorRegistry"],
      settings: settings as never,
      catalogClient: {} as FactoryArgs["catalogClient"],
      secrets: undefined,
    });
    expect(await service.getPlatformNotificationDefaults()).toEqual(saved);
  });

  it("requires settings and the catalog client (a surface cannot drop them)", () => {
    // @ts-expect-error settings and catalogClient are required keys
    const missing: FactoryArgs = {
      database: {} as FactoryArgs["database"],
      registry: {} as FactoryArgs["registry"],
      collectorRegistry: {} as FactoryArgs["collectorRegistry"],
      secrets: undefined,
    };
    expect(missing).toBeDefined();
  });
});

describe("write surfaces share the router's wiring (parity guard)", () => {
  const source = readFileSync(path.join(import.meta.dir, "index.ts"), "utf8");

  it("GitOps writes through the fully wired service", () => {
    const createService = /createService:\s*([^,\n]+)/.exec(source)?.[1]?.trim();
    expect(createService).toBe("() => wiredService");
  });

  it("automation actions write through the fully wired service", () => {
    const block = /createHealthCheckActions\(\{([\s\S]*?)\}\)/.exec(source)?.[1] ?? "";
    expect(block).toContain("service: wiredService");
  });

  it("the shared service is built by the write-service factory", () => {
    expect(source).toMatch(/const wiredService = createHealthCheckWriteService\(/);
  });
});
