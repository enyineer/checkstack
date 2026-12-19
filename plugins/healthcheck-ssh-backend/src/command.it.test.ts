import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "bun:test";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { describeItService, freePort, itServices } from "@checkstack/test-utils-backend";
import { Client, utils } from "ssh2";
import { CommandCollector, commandResultContract } from "./command-collector";
import { SshHealthCheckStrategy } from "./strategy";

// Real OpenSSH server (linuxserver/openssh-server) driven through the REAL
// strategy (ssh2 client) and the REAL command collector.
//
// Contract decisions (healthcheck-collectors.md):
// - A non-zero exit code is a COMPLETED command: `exitCode` is an assertable
//   metric and the collector never sets `error` for it.
// - stdout / stderr are captured as metrics.
// - Auth failure, wrong key, host key mismatch, unreachable port: createClient
//   rejects (transport failure).
// - OpenSSH 9.8+ penalizes a source IP after failed auths (PerSourcePenalties) and
//   then refuses connections for a while, so this suite keeps its deliberate
//   auth failures to two (wrong password, unknown key) and runs them last.
// - A command killed by a signal has no exit code; it is reported as
//   128 + signal (never 0), see ssh2-client.ts `resolveExitCode`.

const { host, port, passwordUser, password, keyPath, rsaKeyPath } = itServices.ssh;

const passwordConfig = { host, port, username: passwordUser, password, timeout: 8000 };
const keyConfig = (privateKey: string) => ({
  host,
  port,
  username: passwordUser,
  privateKey,
  timeout: 8000,
});

/**
 * OpenSSH 9.8+ refuses a source for a while after failed auths, which surfaces
 * as "Connection lost before handshake" / a reset. That is the server's rate
 * limit, not the behaviour under test, so only that signature is retried (a
 * back-to-back local run would otherwise flake); every other failure passes
 * through untouched.
 */
const REFUSED = /connection lost before handshake|ECONNRESET|socket hang up|timed out while waiting for handshake/i;

async function createClientRetrying({ config }: { config: Record<string, unknown> }) {
  const deadline = Date.now() + 45_000;
  for (;;) {
    try {
      return await new SshHealthCheckStrategy().createClient({ config: config });
    } catch (error) {
      if (!REFUSED.test(String(error)) || Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

async function run({
  command,
  config = passwordConfig,
}: {
  command: string;
  config?: Record<string, unknown>;
}) {
  const connected = await createClientRetrying({ config });
  try {
    return await new CommandCollector().execute({
      config: { command },
      client: connected.client,
      pluginId: "healthcheck-ssh",
    });
  } finally {
    connected.close();
  }
}

function verdictOf({
  rules,
  result,
}: {
  rules: Array<{ field: string; operator: string; value?: string | number | boolean }>;
  result: Record<string, unknown>;
}) {
  return evaluateAssertionSet({ set: normalizeAssertionSet(rules), result }).verdict;
}

/** Capture the server's host key through ssh2's verifier (the real handshake). */
async function fetchHostKeySha256(): Promise<string> {
  const deadline = Date.now() + 45_000;
  for (;;) {
    try {
      return await fetchHostKeyOnce();
    } catch (error) {
      if (!REFUSED.test(String(error)) || Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

function fetchHostKeyOnce(): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    client.on("error", reject);
    client.connect({
      host,
      port,
      username: passwordUser,
      password: "irrelevant",
      hostVerifier: (key: Buffer) => {
        resolve(`SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`);
        client.destroy();
        return true;
      },
    });
  });
}

describeItService("ssh", "ssh strategy + command collector", () => {
  let hostKey: string;

  beforeAll(async () => {
    hostKey = await fetchHostKeySha256();
  });

  it("password auth: a command with exit 0 exposes exitCode 0 and its stdout", async () => {
    const out = await run({ command: "echo hello-it" });
    expect(out.error).toBeUndefined();
    expect(out.result.exitCode).toBe(0);
    expect(out.result.stdout).toBe("hello-it");
    expect(out.result.stderr).toBe("");
    expect(
      verdictOf({
        rules: [{ field: "exitCode", operator: "equals", value: 0 }],
        result: out.result,
      }),
    ).toBe("healthy");
  });

  it("ed25519 key auth works", async () => {
    const out = await run({
      command: "whoami",
      config: keyConfig(readFileSync(keyPath, "utf8")),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.stdout).toBe(passwordUser);
  });

  it("RSA key auth works", async () => {
    const out = await run({
      command: "whoami",
      config: keyConfig(readFileSync(rsaKeyPath, "utf8")),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.stdout).toBe(passwordUser);
  });

  it("a non-zero exit is a COMPLETED command: exitCode exposed, no error, 'exitCode equals 3' passes", async () => {
    const out = await run({ command: "exit 3" });
    expect(out.error).toBeUndefined();
    expect(out.result.exitCode).toBe(3);
    expect(
      verdictOf({
        rules: [{ field: "exitCode", operator: "equals", value: 3 }],
        result: out.result,
      }),
    ).toBe("healthy");
    // The collector's default rule (exitCode equals 0) fails: an assertion failure, not a transport error.
    expect(
      verdictOf({
        rules: [{ field: "exitCode", operator: "equals", value: 0 }],
        result: out.result,
      }),
    ).not.toBe("healthy");
  });

  it("a missing command exits 127 with stderr captured, still no error", async () => {
    const out = await run({ command: "definitely-not-a-command-it" });
    expect(out.error).toBeUndefined();
    expect(out.result.exitCode).toBe(127);
    expect(out.result.stderr).toMatch(/not found/i);
  });

  it("captures stdout and stderr separately", async () => {
    const out = await run({ command: "echo out-text; echo err-text 1>&2; exit 2" });
    expect(out.error).toBeUndefined();
    expect(out.result.stdout).toBe("out-text");
    expect(out.result.stderr).toBe("err-text");
    expect(out.result.exitCode).toBe(2);
  });

  it("a command killed by a signal never looks like success (exit 128 + 9)", async () => {
    const out = await run({ command: "sh -c 'kill -9 $$'" });
    expect(out.error).toBeUndefined();
    expect(out.result.exitCode).toBe(137);
  });

  it("the result contract's assertable fields are present", async () => {
    const out = await run({ command: "true" });
    for (const field of Object.keys(commandResultContract.assertable)) {
      expect(out.result).toHaveProperty(field);
    }
  });

  it("a wrong password rejects createClient (transport failure)", async () => {
    await expect(
      run({ command: "true", config: { ...passwordConfig, password: "wrong" } }),
    ).rejects.toThrow(/authentication/i);
  });

  it("a key the server does not know rejects createClient", async () => {
    const stranger = utils.generateKeyPairSync("ed25519");
    await expect(
      run({ command: "true", config: keyConfig(stranger.private) }),
    ).rejects.toThrow(/authentication/i);
  });

  it("an unreachable port rejects createClient quickly", async () => {
    const closedPort = await freePort();
    const started = Date.now();
    await expect(
      run({ command: "true", config: { ...passwordConfig, port: closedPort, timeout: 2000 } }),
    ).rejects.toThrow(/ECONNREFUSED|connect/i);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("a pinned host key fingerprint that matches the server is accepted", async () => {
    const out = await run({
      command: "echo pinned",
      config: { ...passwordConfig, hostKeyFingerprint: hostKey },
    });
    expect(out.error).toBeUndefined();
    expect(out.result.stdout).toBe("pinned");
  });

  it("a pinned host key fingerprint that does not match rejects createClient", async () => {
    const wrong = `SHA256:${createHash("sha256").update("not-the-key").digest("base64").replace(/=+$/, "")}`;
    await expect(
      run({ command: "true", config: { ...passwordConfig, hostKeyFingerprint: wrong } }),
    ).rejects.toThrow(/host key verification failed/i);
  });

  it("a malformed host key pin is a config error and rejects createClient", async () => {
    await expect(
      run({ command: "true", config: { ...passwordConfig, hostKeyFingerprint: "SHA256:short" } }),
    ).rejects.toThrow(/invalid ssh host key fingerprint/i);
  });
});
