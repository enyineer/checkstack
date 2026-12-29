import { describe, expect, it, mock } from "bun:test";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { CertificateCollector } from "./certificate-collector";
import {
  TlsHealthCheckStrategy,
  TlsClient,
  TlsConnection,
  CertificateInfo,
} from "./strategy";

describe("TlsHealthCheckStrategy", () => {
  // Create a valid certificate info (30 days until expiry)
  const createCertInfo = (
    overrides: Partial<{
      subject: string;
      issuer: string;
      issuerOrg: string | undefined;
      validFrom: Date;
      validTo: Date;
    }> = {},
  ): CertificateInfo => {
    const validFrom =
      overrides.validFrom ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const validTo =
      overrides.validTo ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    // Check if issuerOrg was explicitly set (even to undefined)
    const hasIssuerOrg = "issuerOrg" in overrides;
    const issuerOrg = hasIssuerOrg ? overrides.issuerOrg : "DigiCert Inc";

    return {
      subject: { CN: overrides.subject ?? "example.com" },
      issuer: {
        CN: overrides.issuer ?? "DigiCert",
        O: issuerOrg,
      },
      valid_from: validFrom.toISOString(),
      valid_to: validTo.toISOString(),
    };
  };

  // Helper to create mock TLS client
  const createMockClient = (
    config: {
      authorized?: boolean;
      cert?: CertificateInfo;
      protocol?: string;
      cipher?: string;
      error?: Error;
    } = {},
  ): TlsClient => ({
    connect: mock(() =>
      config.error
        ? Promise.reject(config.error)
        : Promise.resolve({
            connection: {
              authorized: config.authorized ?? true,
              getPeerCertificate: () => config.cert ?? createCertInfo(),
              getProtocol: () => config.protocol ?? "TLSv1.3",
              getCipher: () =>
                config.cipher ? { name: config.cipher } : null,
              end: mock(() => {}),
            } as TlsConnection,
            connectMs: 3,
            tlsMs: 12,
          }),
    ),
  });

  describe("minimum days before expiry", () => {
    const connect = ({ days, minDays }: { days: number; minDays?: number }) =>
      new TlsHealthCheckStrategy(
        createMockClient({
          cert: createCertInfo({ validTo: new Date(Date.now() + (days + 0.5) * 24 * 60 * 60 * 1000) }),
        }),
      ).createClient({
        config: { host: "example.com", ...(minDays === undefined ? {} : { minDaysUntilExpiry: minDays }) },
      });

    it("reports a certificate that ends too soon, also with the default of 30 days", async () => {
      expect((await connect({ days: 4, minDays: 30 })).connectionProblem).toBe(
        "The certificate expires in 4 days, but this check needs at least 30 days",
      );
      expect((await connect({ days: 29 })).connectionProblem).toBeDefined();
      expect((await connect({ days: 30 })).connectionProblem).toBeUndefined();
      expect((await connect({ days: -3, minDays: 0 })).connectionProblem).toBe("The certificate has expired");
    });

    it("becomes a rule of the certificate item, not a collector error", async () => {
      const { client } = await connect({ days: 4, minDays: 30 });
      const collector = new CertificateCollector();
      const outcome = await collector.execute({ config: {}, client, pluginId: "healthcheck-tls" });
      expect(outcome.error).toBeUndefined();
      const grade = (minDaysRemaining: number | undefined) => {
        const result = { ...outcome.result, minDaysRemaining };
        return evaluateAssertionSet({
          set: normalizeAssertionSet([...collector.compileAssertions({ config: {}, result })]),
          result,
          describeField: (field) => collector.resultContract.describeField(field),
        });
      };
      const graded = grade(outcome.result.minDaysRemaining);
      expect(graded.verdict).toBe("unhealthy");
      expect(graded.summary).toContain("Days remaining");
      expect(grade(4).verdict).toBe("healthy");
      // A satellite that does not send the minimum yet.
      expect(grade(undefined).rules).toEqual([]);
    });
  });

  describe("server name", () => {
    const servernameFor = async (config: Record<string, unknown>) => {
      const client = createMockClient();
      await new TlsHealthCheckStrategy(client).createClient({ config });
      return client.connect;
    };

    it("sends a DNS name and leaves an IP address out", async () => {
      expect(await servernameFor({ host: "a.test" })).toHaveBeenCalledWith(
        expect.objectContaining({ servername: "a.test" }),
      );
      expect(await servernameFor({ host: "10.0.0.5", servername: "a.test" })).toHaveBeenCalledWith(
        expect.objectContaining({ host: "10.0.0.5", servername: "a.test" }),
      );
      for (const host of ["10.0.0.5", "::1"]) {
        expect(await servernameFor({ host })).toHaveBeenCalledWith(
          expect.not.objectContaining({ servername: expect.anything() }),
        );
      }
    });
  });

  describe("createClient", () => {
    it("should return a connected client", async () => {
      const strategy = new TlsHealthCheckStrategy(createMockClient());

      const connectedClient = await strategy.createClient({ config: {
        host: "example.com",
        port: 443,
        timeout: 5000,
        minDaysUntilExpiry: 7,
        rejectUnauthorized: true,
      } });

      expect(connectedClient.client).toBeDefined();
      expect(connectedClient.client.exec).toBeDefined();
      expect(connectedClient.close).toBeDefined();

      connectedClient.close();
    });

    it("surfaces measured connect + TLS handshake timings", async () => {
      const strategy = new TlsHealthCheckStrategy(createMockClient());

      const connectedClient = await strategy.createClient({ config: {
        host: "example.com",
        port: 443,
        timeout: 5000,
        minDaysUntilExpiry: 7,
        rejectUnauthorized: true,
      } });

      expect(connectedClient.timings).toEqual({ connectMs: 3, tlsMs: 12 });

      connectedClient.close();
    });

    it("connects with a concrete (already-rendered) host", async () => {
      // The executor renders `{{ environment.host }}` upstream, so createClient
      // always sees a concrete value; verify it is forwarded to the TLS connect.
      const mockClient = createMockClient();
      const strategy = new TlsHealthCheckStrategy(mockClient);

      const connectedClient = await strategy.createClient({ config: {
        host: "rendered.example.com",
        port: 443,
        timeout: 5000,
        minDaysUntilExpiry: 7,
        rejectUnauthorized: true,
      } });

      expect(mockClient.connect).toHaveBeenCalledWith(
        expect.objectContaining({
          host: "rendered.example.com",
          servername: "rendered.example.com",
        }),
      );

      connectedClient.close();
    });

    it("throws when the rendered host is empty (transport failure)", async () => {
      // An env-less run renders `{{ environment.host }}` to "". A required target
      // that renders empty is a config error, not a silent empty connection.
      const mockClient = createMockClient();
      const strategy = new TlsHealthCheckStrategy(mockClient);

      await expect(
        strategy.createClient({ config: {
          host: "",
          port: 443,
          timeout: 5000,
          minDaysUntilExpiry: 7,
          rejectUnauthorized: true,
        } }),
      ).rejects.toThrow("Rendered host is empty");

      expect(mockClient.connect).not.toHaveBeenCalled();
    });

    it("throws when the rendered host is whitespace-only", async () => {
      const mockClient = createMockClient();
      const strategy = new TlsHealthCheckStrategy(mockClient);

      await expect(
        strategy.createClient({ config: {
          host: "   ",
          port: 443,
          timeout: 5000,
          minDaysUntilExpiry: 7,
          rejectUnauthorized: true,
        } }),
      ).rejects.toThrow("Rendered host is empty");

      expect(mockClient.connect).not.toHaveBeenCalled();
    });

    it("falls back to host for an empty rendered SNI servername", async () => {
      const mockClient = createMockClient();
      const strategy = new TlsHealthCheckStrategy(mockClient);

      const connectedClient = await strategy.createClient({ config: {
        host: "rendered.example.com",
        port: 443,
        timeout: 5000,
        minDaysUntilExpiry: 7,
        rejectUnauthorized: true,
        servername: "",
      } });

      expect(mockClient.connect).toHaveBeenCalledWith(
        expect.objectContaining({ servername: "rendered.example.com" }),
      );

      connectedClient.close();
    });

    it("should throw for connection error during client creation", async () => {
      const strategy = new TlsHealthCheckStrategy(
        createMockClient({ error: new Error("Connection refused") }),
      );

      await expect(
        strategy.createClient({ config: {
          host: "example.com",
          port: 443,
          timeout: 5000,
          minDaysUntilExpiry: 7,
          rejectUnauthorized: true,
        } }),
      ).rejects.toThrow("Connection refused");
    });
  });

  describe("client.exec (inspect action)", () => {
    it("should return valid certificate info", async () => {
      const strategy = new TlsHealthCheckStrategy(createMockClient());

      const connectedClient = await strategy.createClient({ config: {
        host: "example.com",
        port: 443,
        timeout: 5000,
        minDaysUntilExpiry: 7,
        rejectUnauthorized: true,
      } });

      const result = await connectedClient.client.exec({ action: "inspect" });

      expect(result.isValid).toBe(true);
      expect(result.daysRemaining).toBeGreaterThan(0);
      expect(result.subject).toBe("example.com");

      connectedClient.close();
    });

    it("should return invalid for unauthorized certificate", async () => {
      const strategy = new TlsHealthCheckStrategy(
        createMockClient({ authorized: false }),
      );

      const connectedClient = await strategy.createClient({ config: {
        host: "example.com",
        port: 443,
        timeout: 5000,
        minDaysUntilExpiry: 7,
        rejectUnauthorized: false, // Don't reject to allow connection
      } });

      const result = await connectedClient.client.exec({ action: "inspect" });

      expect(result.isValid).toBe(false);

      connectedClient.close();
    });

    it("should detect self-signed certificates", async () => {
      const selfSignedCert = createCertInfo({
        subject: "localhost",
        issuer: "localhost",
        issuerOrg: undefined,
      });

      const strategy = new TlsHealthCheckStrategy(
        createMockClient({ cert: selfSignedCert, authorized: false }),
      );

      const connectedClient = await strategy.createClient({ config: {
        host: "localhost",
        port: 443,
        timeout: 5000,
        minDaysUntilExpiry: 0,
        rejectUnauthorized: false,
      } });

      const result = await connectedClient.client.exec({ action: "inspect" });

      expect(result.isSelfSigned).toBe(true);

      connectedClient.close();
    });
  });

  describe("mergeResult", () => {
    it("should calculate averages correctly", () => {
      const strategy = new TlsHealthCheckStrategy();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            isValid: true,
            isSelfSigned: false,
            issuer: "DigiCert",
            subject: "example.com",
            validFrom: "2024-01-01",
            validTo: "2025-01-01",
            daysUntilExpiry: 30,
          },
        },
        {
          id: "2",
          status: "healthy" as const,
          latencyMs: 150,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            isValid: true,
            isSelfSigned: false,
            issuer: "DigiCert",
            subject: "example.com",
            validFrom: "2024-01-01",
            validTo: "2025-01-01",
            daysUntilExpiry: 20,
          },
        },
      ];

      let aggregated = strategy.mergeResult({ existing: undefined, run: runs[0] });
      aggregated = strategy.mergeResult({ existing: aggregated, run: runs[1] });

      expect(aggregated.avgDaysUntilExpiry.avg).toBe(25);
      expect(aggregated.minDaysUntilExpiry.min).toBe(20);
      expect(aggregated.invalidCount.count).toBe(0);
      expect(aggregated.errorCount.count).toBe(0);
    });

    it("should count invalid and errors", () => {
      const strategy = new TlsHealthCheckStrategy();
      const runs = [
        {
          id: "1",
          status: "unhealthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            isValid: false,
            isSelfSigned: false,
            issuer: "",
            subject: "",
            validFrom: "",
            validTo: "",
            daysUntilExpiry: 0,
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
            isValid: false,
            isSelfSigned: false,
            issuer: "",
            subject: "",
            validFrom: "",
            validTo: "",
            daysUntilExpiry: 0,
            error: "Connection refused",
          },
        },
      ];

      let aggregated = strategy.mergeResult({ existing: undefined, run: runs[0] });
      aggregated = strategy.mergeResult({ existing: aggregated, run: runs[1] });

      expect(aggregated.invalidCount.count).toBe(2);
      expect(aggregated.errorCount.count).toBe(1);
    });
  });
});
