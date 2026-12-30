import { describe, expect, it, mock } from "bun:test";
import {
  CertificateCollector,
  parseTlsProtocolVersion,
} from "./certificate-collector";
import type {
  TlsTransportClient,
  TlsCertificateInfo,
} from "./transport-client";

describe("CertificateCollector", () => {
  const createMockClient = (
    response: Partial<TlsCertificateInfo> = {},
  ): TlsTransportClient => ({
    exec: mock(() =>
      Promise.resolve({
        isValid: response.isValid ?? true,
        isSelfSigned: response.isSelfSigned ?? false,
        subject: response.subject ?? "CN=example.com",
        issuer: response.issuer ?? "CN=Let's Encrypt",
        validFrom: response.validFrom ?? "2024-01-01T00:00:00Z",
        validTo: response.validTo ?? "2999-01-01T00:00:00Z",
        daysUntilExpiry: response.daysUntilExpiry ?? 365,
        daysRemaining: response.daysRemaining ?? 365,
        hostnameMatch: response.hostnameMatch,
        error: response.error,
      }),
    ),
  });

  describe("execute", () => {
    it("should get certificate info successfully", async () => {
      const collector = new CertificateCollector();
      const client = createMockClient({ daysRemaining: 90 });

      const result = await collector.execute({
        config: {},
        client,
        pluginId: "test",
      });

      expect(result.result.subject).toBe("CN=example.com");
      expect(result.result.issuer).toBe("CN=Let's Encrypt");
      expect(result.result.daysRemaining).toBe(90);
      expect(result.result.valid).toBe(true);
      expect(result.error).toBeUndefined();
    });

    it("should return error for failed TLS connection", async () => {
      const collector = new CertificateCollector();
      const client = createMockClient({
        error: "Connection refused",
        isValid: false,
        daysRemaining: 0,
        daysUntilExpiry: 0,
      });

      const result = await collector.execute({
        config: {},
        client,
        pluginId: "test",
      });

      expect(result.result.valid).toBe(false);
      expect(result.error).toBe("Connection refused");
    });

    it.each([
      ["expired", { validTo: "2020-01-01T00:00:00Z" }],
      ["not valid yet", { validFrom: "2998-01-01T00:00:00Z" }],
      ["not trusted", { isValid: false }],
      ["issued for another host", { hostnameMatch: false }],
    ])("is invalid when the certificate is %s", async (_name, facts) => {
      const { result } = await new CertificateCollector().execute({
        config: {},
        client: createMockClient({ daysRemaining: 90, ...facts }),
        pluginId: "test",
      });
      expect(result.valid).toBe(false);
      // The day count stays what it is.
      expect(result.daysRemaining).toBe(90);
    });

    it("stays valid on the last day, and reports trust and self-signing", async () => {
      const { result } = await new CertificateCollector().execute({
        config: {},
        client: createMockClient({ daysRemaining: 0 }),
        pluginId: "test",
      });
      expect(result).toMatchObject({
        valid: true,
        trusted: true,
        selfSigned: false,
      });
    });

  });

  describe("mergeResult", () => {
    it("should calculate average days remaining", () => {
      const collector = new CertificateCollector();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            subject: "CN=a.com",
            issuer: "CN=CA",
            validFrom: "",
            validTo: "",
            daysRemaining: 30,
            valid: true,
          },
        },
        {
          id: "2",
          status: "healthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            subject: "CN=a.com",
            issuer: "CN=CA",
            validFrom: "",
            validTo: "",
            daysRemaining: 60,
            valid: true,
          },
        },
      ];

      let aggregated = collector.mergeResult({
        existing: undefined,
        run: runs[0],
      });
      aggregated = collector.mergeResult({
        existing: aggregated,
        run: runs[1],
      });

      expect(aggregated.avgDaysRemaining.avg).toBe(45);
      expect(aggregated.validRate.rate).toBe(100);
    });

    it("should calculate valid rate correctly", () => {
      const collector = new CertificateCollector();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            subject: "CN=a.com",
            issuer: "CN=CA",
            validFrom: "",
            validTo: "",
            daysRemaining: 30,
            valid: true,
          },
        },
        {
          id: "2",
          status: "unhealthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            subject: "CN=a.com",
            issuer: "CN=CA",
            validFrom: "",
            validTo: "",
            daysRemaining: 0,
            valid: false,
          },
        },
      ];

      let aggregated = collector.mergeResult({
        existing: undefined,
        run: runs[0],
      });
      aggregated = collector.mergeResult({
        existing: aggregated,
        run: runs[1],
      });

      expect(aggregated.validRate.rate).toBe(50);
    });
  });

  describe("metadata", () => {
    it("should have correct static properties", () => {
      const collector = new CertificateCollector();

      expect(collector.id).toBe("certificate");
      expect(collector.label).toBe("TLS certificate");
      expect(collector.allowMultiple).toBe(false);
      expect(collector.supportedPlugins).toHaveLength(1);
    });
  });
});

describe("TLS protocol and hostname metrics", () => {
  it("maps the negotiated protocol to a comparable version number", () => {
    expect(parseTlsProtocolVersion({ protocol: "TLSv1.3" })).toBe(1.3);
    expect(parseTlsProtocolVersion({ protocol: "TLSv1.2" })).toBe(1.2);
    expect(parseTlsProtocolVersion({ protocol: "TLSv1.1" })).toBe(1.1);
    expect(parseTlsProtocolVersion({ protocol: "TLSv1" })).toBe(1);
    expect(parseTlsProtocolVersion({ protocol: "SSLv3" })).toBeUndefined();
  });

  it("forwards protocol, cipher and hostname match as metrics without an error", async () => {
    const collector = new CertificateCollector();
    const client: TlsTransportClient = {
      exec: mock(() =>
        Promise.resolve({
          isValid: true,
          isSelfSigned: false,
          subject: "example.com",
          issuer: "CA",
          validFrom: "a",
          validTo: "b",
          daysUntilExpiry: 90,
          daysRemaining: 90,
          protocol: "TLSv1.0",
          cipher: "AES128-SHA",
          hostnameMatch: false,
        }),
      ),
    };
    const result = await collector.execute({ config: {}, client, pluginId: "t" });
    // A legacy protocol and a name mismatch are metrics, never a failure.
    expect(result.error).toBeUndefined();
    expect(result.result.protocol).toBe("TLSv1.0");
    expect(result.result.protocolVersion).toBe(1);
    expect(result.result.cipher).toBe("AES128-SHA");
    expect(result.result.hostnameMatch).toBe(false);
  });

  it("omits the metrics when the client reports none", async () => {
    const collector = new CertificateCollector();
    const client: TlsTransportClient = {
      exec: mock(() =>
        Promise.resolve({
          isValid: true,
          isSelfSigned: false,
          subject: "s",
          issuer: "i",
          validFrom: "a",
          validTo: "b",
          daysUntilExpiry: 5,
          daysRemaining: 5,
        }),
      ),
    };
    const result = await collector.execute({ config: {}, client, pluginId: "t" });
    expect(result.result.protocol).toBeUndefined();
    expect(result.result.hostnameMatch).toBeUndefined();
  });
});
