import { formatGrpcAddress, grpcChannelTarget } from "./strategy";
import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { afterEach, describe, expect, it, mock } from "bun:test";
import tls from "node:tls";

import {
  GrpcHealthCheckStrategy,
  GrpcHealthClient,
  GrpcHealthStatusType,
  buildGrpcCredentials,
} from "./strategy";

describe("GrpcHealthCheckStrategy", () => {
  // Helper to create mock gRPC client
  const createMockClient = (
    config: {
      status?: GrpcHealthStatusType;
      error?: Error;
    } = {},
  ): GrpcHealthClient => ({
    check: mock(() =>
      config.error
        ? Promise.reject(config.error)
        : Promise.resolve({ status: config.status ?? "SERVING" }),
    ),
  });

  describe("Trust Checkstack's certificates", () => {
    const EXTRA =
      "-----BEGIN CERTIFICATE-----\nextra\n-----END CERTIFICATE-----";
    afterEach(() => setOutboundTrustProvider(undefined));

    const checkCa = async (
      extra: Record<string, unknown>,
    ): Promise<unknown> => {
      const mockClient = createMockClient();
      const strategy = new GrpcHealthCheckStrategy(mockClient);
      const connected = await strategy.createClient({
        config: {
          host: "grpc.example.com",
          port: 443,
          timeout: 5000,
          useTls: true,
          ...extra,
        },
      });
      await connected.client.exec({ service: "" });
      connected.close();
      const arg = (mockClient.check as ReturnType<typeof mock>).mock
        .calls[0]?.[0] as { ca?: unknown };
      return arg.ca;
    };

    it("on: includes the extra CA and the system roots", async () => {
      setOutboundTrustProvider(async () => [EXTRA]);
      expect(await checkCa({ trustCheckstackCertificates: true })).toEqual([
        ...tls.rootCertificates,
        EXTRA,
      ]);
    });

    it("on by default when the field is absent", async () => {
      setOutboundTrustProvider(async () => [EXTRA]);
      expect(await checkCa({})).toContain(EXTRA);
    });

    it("off: does not include the extra CA", async () => {
      setOutboundTrustProvider(async () => [EXTRA]);
      expect(
        await checkCa({ trustCheckstackCertificates: false }),
      ).toBeUndefined();
    });

    it("TLS off: no CA is resolved", async () => {
      setOutboundTrustProvider(async () => [EXTRA]);
      expect(await checkCa({ useTls: false })).toBeUndefined();
    });

    it("falls back to system roots when the provider fails", async () => {
      setOutboundTrustProvider(async () => {
        throw new Error("boom");
      });
      expect(await checkCa({})).toBeUndefined();
    });

    it("builds channel credentials for each mode", () => {
      expect(buildGrpcCredentials({ useTls: false })._isSecure()).toBe(false);
      expect(buildGrpcCredentials({ useTls: true })._isSecure()).toBe(true);
      expect(
        buildGrpcCredentials({
          useTls: true,
          ca: [...tls.rootCertificates],
        })._isSecure(),
      ).toBe(true);
    });

    it("migrates v2 configs to trust Checkstack's certificates", async () => {
      const strategy = new GrpcHealthCheckStrategy(createMockClient());
      const migrated = await strategy.config.migrateRecord({
        version: 2,
        data: { host: "h", port: 1 },
      });
      expect(migrated.version).toBe(3);
      expect(migrated.data).toMatchObject({
        trustCheckstackCertificates: true,
      });
      const kept = await strategy.config.migrateRecord({
        version: 2,
        data: { trustCheckstackCertificates: false },
      });
      expect(kept.data).toMatchObject({ trustCheckstackCertificates: false });
    });
  });

  describe("createClient", () => {
    it("should return a connected client", async () => {
      const strategy = new GrpcHealthCheckStrategy(createMockClient());

      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 50051,
          timeout: 5000,
        },
      });

      expect(connectedClient.client).toBeDefined();
      expect(connectedClient.client.exec).toBeDefined();
      expect(connectedClient.close).toBeDefined();

      connectedClient.close();
    });

    it("dials a concrete (already-rendered) host", async () => {
      // The executor renders `{{ environment.host }}` upstream, so createClient
      // always sees a concrete value; verify it reaches the gRPC client.
      const mockClient = createMockClient();
      const strategy = new GrpcHealthCheckStrategy(mockClient);

      const connectedClient = await strategy.createClient({
        config: {
          host: "rendered.example.com",
          port: 50051,
          timeout: 5000,
        },
      });

      await connectedClient.client.exec({ service: "" });

      expect(mockClient.check).toHaveBeenCalledWith(
        expect.objectContaining({ host: "rendered.example.com" }),
      );

      connectedClient.close();
    });

    it("throws when the rendered host is empty (transport failure)", async () => {
      // An env-less run renders `{{ environment.host }}` to "". A required target
      // that renders empty is a config error, not a silent empty dial.
      const mockClient = createMockClient();
      const strategy = new GrpcHealthCheckStrategy(mockClient);

      await expect(
        strategy.createClient({
          config: { host: "", port: 50051, timeout: 5000 },
        }),
      ).rejects.toThrow("Rendered host is empty");

      expect(mockClient.check).not.toHaveBeenCalled();
    });

    it("throws when the rendered host is whitespace-only", async () => {
      const mockClient = createMockClient();
      const strategy = new GrpcHealthCheckStrategy(mockClient);

      await expect(
        strategy.createClient({
          config: { host: "   ", port: 50051, timeout: 5000 },
        }),
      ).rejects.toThrow("Rendered host is empty");

      expect(mockClient.check).not.toHaveBeenCalled();
    });
  });

  describe("client.exec (health check action)", () => {
    it("should return SERVING status for healthy service", async () => {
      const strategy = new GrpcHealthCheckStrategy(createMockClient());

      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 50051,
          timeout: 5000,
        },
      });

      const result = await connectedClient.client.exec({ service: "" });

      expect(result.status).toBe("SERVING");
      // The RPC round-trip is recorded as processingMs (last-request-wins).
      expect(connectedClient.timings?.processingMs).toBeGreaterThanOrEqual(0);

      connectedClient.close();
    });

    it("should return NOT_SERVING status for unhealthy service", async () => {
      const strategy = new GrpcHealthCheckStrategy(
        createMockClient({ status: "NOT_SERVING" }),
      );

      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 50051,
          timeout: 5000,
        },
      });

      const result = await connectedClient.client.exec({ service: "" });

      expect(result.status).toBe("NOT_SERVING");

      connectedClient.close();
    });

    it("should return error for connection failure", async () => {
      const strategy = new GrpcHealthCheckStrategy(
        createMockClient({ error: new Error("Connection refused") }),
      );

      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 50051,
          timeout: 5000,
        },
      });

      const result = await connectedClient.client.exec({ service: "" });

      expect(result.error).toContain("Connection refused");
      // A failed RPC still records the elapsed processing time.
      expect(connectedClient.timings?.processingMs).toBeGreaterThanOrEqual(0);

      connectedClient.close();
    });

    it("should check specific service", async () => {
      const mockClient = createMockClient();
      const strategy = new GrpcHealthCheckStrategy(mockClient);

      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 50051,
          timeout: 5000,
        },
      });

      await connectedClient.client.exec({ service: "my.custom.Service" });

      expect(mockClient.check).toHaveBeenCalledWith(
        expect.objectContaining({ service: "my.custom.Service" }),
      );

      connectedClient.close();
    });
  });

  describe("mergeResult", () => {
    it("should calculate averages correctly", () => {
      const strategy = new GrpcHealthCheckStrategy();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 10,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            responseTimeMs: 5,
            status: "SERVING" as const,
          },
        },
        {
          id: "2",
          status: "healthy" as const,
          latencyMs: 20,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            responseTimeMs: 15,
            status: "SERVING" as const,
          },
        },
      ];

      let aggregated = strategy.mergeResult({
        existing: undefined,
        run: runs[0],
      });
      aggregated = strategy.mergeResult({ existing: aggregated, run: runs[1] });

      expect(aggregated.avgResponseTime.avg).toBe(10);
      expect(aggregated.successRate.rate).toBe(100);
      expect(aggregated.servingCount.count).toBe(2);
      expect(aggregated.errorCount.count).toBe(0);
    });

    it("should count errors and non-serving", () => {
      const strategy = new GrpcHealthCheckStrategy();
      const runs = [
        {
          id: "1",
          status: "unhealthy" as const,
          latencyMs: 10,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            responseTimeMs: 5,
            status: "NOT_SERVING" as const,
          },
        },
        {
          id: "2",
          status: "unhealthy" as const,
          latencyMs: 0,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: false,
            responseTimeMs: 0,
            status: "UNKNOWN" as const,
            error: "Connection refused",
          },
        },
      ];

      let aggregated = strategy.mergeResult({
        existing: undefined,
        run: runs[0],
      });
      aggregated = strategy.mergeResult({ existing: aggregated, run: runs[1] });

      expect(aggregated.errorCount.count).toBe(1);
      expect(aggregated.servingCount.count).toBe(0);
      expect(aggregated.successRate.rate).toBe(0);
    });
  });
});

describe("gRPC channel target", () => {
  it("brackets an IPv6 address so the port stays the port", () => {
    expect(formatGrpcAddress({ host: "2001:db8::1", port: 50_051 })).toBe(
      "[2001:db8::1]:50051",
    );
    expect(formatGrpcAddress({ host: "[2001:db8::1]", port: 443 })).toBe(
      "[2001:db8::1]:443",
    );
    expect(formatGrpcAddress({ host: "grpc.internal", port: 443 })).toBe(
      "grpc.internal:443",
    );
  });

  it("dials the checked address under the configured name", () => {
    const channel = grpcChannelTarget({
      host: "grpc.internal",
      port: 443,
      ip: "10.0.0.7",
      useTls: true,
    });
    expect(channel.address).toBe("10.0.0.7:443");
    expect(channel.options["grpc.default_authority"]).toBe("grpc.internal:443");
    expect(channel.options["grpc.ssl_target_name_override"]).toBe(
      "grpc.internal",
    );
  });
});
