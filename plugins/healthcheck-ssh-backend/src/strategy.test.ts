import { describe, expect, it, mock } from "bun:test";
import { SshHealthCheckStrategy, SshClient } from "./strategy";

describe("SshHealthCheckStrategy", () => {
  // Helper to create mock SSH client
  const createMockClient = (
    config: {
      exitCode?: number;
      stdout?: string;
      stderr?: string;
      execError?: Error;
      connectError?: Error;
    } = {},
  ): SshClient => ({
    connect: mock(() =>
      config.connectError
        ? Promise.reject(config.connectError)
        : Promise.resolve({
            exec: mock(() =>
              config.execError
                ? Promise.reject(config.execError)
                : Promise.resolve({
                    exitCode: config.exitCode ?? 0,
                    stdout: config.stdout ?? "",
                    stderr: config.stderr ?? "",
                  }),
            ),
            end: mock(() => {}),
          }),
    ),
  });

  describe("createClient", () => {
    it("should return a connected client for successful connection", async () => {
      const strategy = new SshHealthCheckStrategy(createMockClient());

      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 22,
          username: "user",
          password: "secret",
          timeout: 5000,
        },
      });

      expect(connectedClient.client).toBeDefined();
      expect(connectedClient.client.exec).toBeDefined();
      expect(connectedClient.close).toBeDefined();
      // The SSH handshake phase is measured up front in createClient.
      expect(connectedClient.timings?.connectMs).toBeGreaterThanOrEqual(0);

      connectedClient.close();
    });

    it("should throw for connection error", async () => {
      const strategy = new SshHealthCheckStrategy(
        createMockClient({ connectError: new Error("Connection refused") }),
      );

      await expect(
        strategy.createClient({
          config: {
            host: "localhost",
            port: 22,
            username: "user",
            password: "secret",
            timeout: 5000,
          },
        }),
      ).rejects.toThrow("Connection refused");
    });

    it("should connect with a concrete rendered host and username", async () => {
      const mockClient = createMockClient();
      const strategy = new SshHealthCheckStrategy(mockClient);

      const connectedClient = await strategy.createClient({
        config: {
          host: "ssh.prod.example.com",
          port: 22,
          username: "deploy",
          password: "secret",
          timeout: 5000,
        },
      });

      expect(mockClient.connect).toHaveBeenCalledWith(
        expect.objectContaining({
          host: "ssh.prod.example.com",
          username: "deploy",
        }),
      );

      connectedClient.close();
    });

    // A required templatable field (host/username) that renders to empty (e.g.
    // `{{ environment.host }}` with no environment) is a config error - it must
    // fail as a transport failure, never attempt an empty connection.
    it("should throw when the rendered host is empty", async () => {
      const mockClient = createMockClient();
      const strategy = new SshHealthCheckStrategy(mockClient);

      await expect(
        strategy.createClient({
          config: {
            host: "",
            port: 22,
            username: "user",
            password: "secret",
            timeout: 5000,
          },
        }),
      ).rejects.toThrow(/Rendered SSH connection fields are empty/);
      expect(mockClient.connect).not.toHaveBeenCalled();
    });

    it("should throw when the rendered username is empty/whitespace", async () => {
      const mockClient = createMockClient();
      const strategy = new SshHealthCheckStrategy(mockClient);

      await expect(
        strategy.createClient({
          config: {
            host: "localhost",
            port: 22,
            username: "   ",
            password: "secret",
            timeout: 5000,
          },
        }),
      ).rejects.toThrow(/Rendered SSH connection fields are empty/);
      expect(mockClient.connect).not.toHaveBeenCalled();
    });
  });

  describe("host key fingerprint", () => {
    const base = {
      host: "localhost",
      port: 22,
      username: "user",
      password: "secret",
      timeout: 5000,
    };

    it("does not pin a host key when unset (stored configs keep working)", async () => {
      const mockClient = createMockClient();
      const strategy = new SshHealthCheckStrategy(mockClient);
      const connected = await strategy.createClient({ config: base });
      const call = (mockClient.connect as ReturnType<typeof mock>).mock
        .calls[0]?.[0] as Record<string, unknown>;
      expect(call.hostKeyFingerprint).toBeUndefined();
      connected.close();
    });

    it("passes the parsed fingerprint to the client", async () => {
      const mockClient = createMockClient();
      const strategy = new SshHealthCheckStrategy(mockClient);
      const fp = "SHA256:" + "A".repeat(43);
      const connected = await strategy.createClient({
        config: {
          ...base,
          hostKeyFingerprint: fp,
        },
      });
      expect(mockClient.connect).toHaveBeenCalledWith(
        expect.objectContaining({
          hostKeyFingerprint: { algorithm: "sha256", value: "A".repeat(43) },
        }),
      );
      connected.close();
    });

    it("treats a blank fingerprint as unset", async () => {
      const mockClient = createMockClient();
      const strategy = new SshHealthCheckStrategy(mockClient);
      const connected = await strategy.createClient({
        config: {
          ...base,
          hostKeyFingerprint: "  ",
        },
      });
      const call = (mockClient.connect as ReturnType<typeof mock>).mock
        .calls[0]?.[0] as Record<string, unknown>;
      expect(call.hostKeyFingerprint).toBeUndefined();
      connected.close();
    });

    it("rejects a malformed fingerprint before connecting", async () => {
      const mockClient = createMockClient();
      const strategy = new SshHealthCheckStrategy(mockClient);
      await expect(
        strategy.createClient({
          config: { ...base, hostKeyFingerprint: "garbage" },
        }),
      ).rejects.toThrow(/Invalid SSH host key fingerprint/);
      expect(mockClient.connect).not.toHaveBeenCalled();
    });

    it("forwards the executor abort signal to the client", async () => {
      const mockClient = createMockClient();
      const strategy = new SshHealthCheckStrategy(mockClient);
      const controller = new AbortController();
      const connected = await strategy.createClient({
        config: base,
        signal: controller.signal,
      });
      expect(mockClient.connect).toHaveBeenCalledWith(
        expect.objectContaining({ signal: controller.signal }),
      );
      connected.close();
    });
  });

  describe("client.exec", () => {
    it("should execute command successfully", async () => {
      const strategy = new SshHealthCheckStrategy(
        createMockClient({ exitCode: 0, stdout: "OK" }),
      );
      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 22,
          username: "user",
          password: "secret",
          timeout: 5000,
        },
      });

      // SSH transport client takes a string command
      const result = await connectedClient.client.exec("echo OK");

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe("OK");
      // exec records the command duration as processingMs (last-command-wins).
      expect(connectedClient.timings?.processingMs).toBeGreaterThanOrEqual(0);

      connectedClient.close();
    });

    it("should return non-zero exit code for failed command", async () => {
      const strategy = new SshHealthCheckStrategy(
        createMockClient({ exitCode: 1, stderr: "Error" }),
      );
      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 22,
          username: "user",
          password: "secret",
          timeout: 5000,
        },
      });

      const result = await connectedClient.client.exec("exit 1");

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe("Error");

      connectedClient.close();
    });
  });

  describe("mergeResult", () => {
    it("should calculate averages correctly", () => {
      const strategy = new SshHealthCheckStrategy();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            connectionTimeMs: 50,
            exitCode: 0,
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
            connectionTimeMs: 100,
            exitCode: 0,
          },
        },
      ];

      let aggregated = strategy.mergeResult({
        existing: undefined,
        run: runs[0],
      });
      aggregated = strategy.mergeResult({ existing: aggregated, run: runs[1] });

      expect(aggregated.avgConnectionTime.avg).toBe(75);
      expect(aggregated.successRate.rate).toBe(100);
      expect(aggregated.errorCount.count).toBe(0);
    });

    it("should count errors", () => {
      const strategy = new SshHealthCheckStrategy();
      const run = {
        id: "1",
        status: "unhealthy" as const,
        latencyMs: 100,
        checkId: "c1",
        timestamp: new Date(),
        metadata: {
          connected: false,
          connectionTimeMs: 100,
          error: "Connection refused",
        },
      };

      const aggregated = strategy.mergeResult({ existing: undefined, run });

      expect(aggregated.errorCount.count).toBe(1);
      expect(aggregated.successRate.rate).toBe(0);
    });
  });
});
