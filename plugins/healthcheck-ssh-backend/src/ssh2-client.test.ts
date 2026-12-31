import { describe, expect, it } from "bun:test";
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import type { Client } from "ssh2";
import { createBoundedOutput, createSsh2Client, resolveExitCode } from "./ssh2-client";
import { parseHostKeyFingerprint } from "./host-key";

const serverKey = Buffer.from("server-host-key");
const serverSha256 = `SHA256:${createHash("sha256")
  .update(serverKey)
  .digest("base64")
  .replace(/=+$/, "")}`;

interface ConnectOptions {
  hostVerifier?: (key: Buffer) => boolean;
}

/**
 * A minimal stand-in for an ssh2 `Client`: on `connect` it runs the host
 * verifier (if any) like ssh2 does, then emits `ready` or `error`.
 */
class FakeSsh2Client extends EventEmitter {
  connectOptions?: ConnectOptions;
  destroyed = 0;
  ended = 0;
  execOutput: {
    stdout?: Buffer[];
    stderr?: Buffer[];
    code: number | null;
    signal?: string;
  } = { code: 0 };
  hang = false;

  connect(options: ConnectOptions) {
    this.connectOptions = options;
    queueMicrotask(() => {
      if (this.hang) return;
      if (options.hostVerifier && !options.hostVerifier(serverKey)) {
        this.emit("error", new Error("Host denied (verification failed)"));
        return;
      }
      this.emit("ready");
    });
    return this;
  }

  exec(
    _command: string,
    cb: (err: Error | undefined, stream: EventEmitter) => void,
  ) {
    const stream = new EventEmitter() as EventEmitter & {
      stderr: EventEmitter;
    };
    stream.stderr = new EventEmitter();
    cb(undefined, stream);
    queueMicrotask(() => {
      for (const c of this.execOutput.stdout ?? []) stream.emit("data", c);
      for (const c of this.execOutput.stderr ?? [])
        stream.stderr.emit("data", c);
      stream.emit("close", this.execOutput.code, this.execOutput.signal);
    });
  }

  destroy() {
    this.destroyed += 1;
    return this;
  }

  end() {
    this.ended += 1;
    return this;
  }
}

const baseConfig = {
  host: "127.0.0.1",
  port: 22,
  username: "u",
  readyTimeout: 1000,
};

function setup(props: { maxOutputBytes?: number } = {}) {
  const fake = new FakeSsh2Client();
  const client = createSsh2Client({
    createClient: () => fake as unknown as Client,
    ...props,
  });
  return { fake, client };
}

describe("createSsh2Client host key verification", () => {
  it("installs no host verifier when no fingerprint is pinned (historical behavior)", async () => {
    const { fake, client } = setup();
    const conn = await client.connect(baseConfig);
    expect(fake.connectOptions?.hostVerifier).toBeUndefined();
    conn.end();
    expect(fake.ended).toBe(1);
  });

  it("connects when the pinned fingerprint matches", async () => {
    const { fake, client } = setup();
    const conn = await client.connect({
      ...baseConfig,
      hostKeyFingerprint: parseHostKeyFingerprint({
        fingerprint: serverSha256,
      }),
    });
    expect(fake.connectOptions?.hostVerifier).toBeDefined();
    conn.end();
  });

  it("fails with a clear transport error and destroys the client on mismatch", async () => {
    const { fake, client } = setup();
    const other = `SHA256:${createHash("sha256")
      .update("another-key")
      .digest("base64")
      .replace(/=+$/, "")}`;
    await expect(
      client.connect({
        ...baseConfig,
        hostKeyFingerprint: parseHostKeyFingerprint({ fingerprint: other }),
      }),
    ).rejects.toThrow(
      `SSH host key verification failed: server presented ${serverSha256}`,
    );
    expect(fake.destroyed).toBe(1);
  });
});

describe("createSsh2Client egress", () => {
  it("dials the checked address and refuses a link-local one", async () => {
    const { fake, client } = setup();
    await expect(
      client.connect({ ...baseConfig, host: "169.254.169.254" }),
    ).rejects.toThrow(/denied egress range/);
    expect(fake.connectOptions).toBeUndefined();
  });
});

describe("createSsh2Client abort", () => {
  it("destroys the client and rejects when the signal aborts mid-handshake", async () => {
    const { fake, client } = setup();
    fake.hang = true;
    const controller = new AbortController();
    const pending = client.connect({ ...baseConfig, signal: controller.signal });
    // The address is resolved first; abort once the client is connecting.
    await Bun.sleep(1);
    controller.abort();
    await expect(pending).rejects.toThrow(/aborted/);
    expect(fake.destroyed).toBe(1);
  });

  it("destroys an established connection when the signal aborts later", async () => {
    const { fake, client } = setup();
    const controller = new AbortController();
    await client.connect({ ...baseConfig, signal: controller.signal });
    controller.abort();
    expect(fake.destroyed).toBe(1);
  });

  it("rejects immediately for an already-aborted signal", async () => {
    const { client } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(
      client.connect({ ...baseConfig, signal: controller.signal }),
    ).rejects.toThrow(/aborted/);
  });
});

describe("createSsh2Client output buffering", () => {
  it("truncates oversized stdout/stderr with a marker and keeps the exit code", async () => {
    const { fake, client } = setup({ maxOutputBytes: 8 });
    fake.execOutput = {
      stdout: [Buffer.from("12345"), Buffer.from("67890"), Buffer.from("x")],
      stderr: [Buffer.from("abcdefghij")],
      code: 3,
    };
    const conn = await client.connect(baseConfig);
    const result = await conn.exec("flood");
    expect(result.exitCode).toBe(3);
    expect(result.stdout).toBe("12345678\n[output truncated after 8 bytes]");
    expect(result.stderr).toBe("abcdefgh\n[output truncated after 8 bytes]");
  });

  it("returns small output untouched", async () => {
    const { fake, client } = setup();
    fake.execOutput = { stdout: [Buffer.from(" OK \n")], code: 0 };
    const conn = await client.connect(baseConfig);
    const result = await conn.exec("echo OK");
    expect(result).toEqual({ exitCode: 0, stdout: "OK", stderr: "" });
  });
});

describe("createBoundedOutput", () => {
  it("stops buffering at the limit", () => {
    const out = createBoundedOutput({ maxBytes: 4 });
    out.push(Buffer.from("ab"));
    out.push(Buffer.from("cd"));
    expect(out.read()).toBe("abcd");
    out.push(Buffer.from("e"));
    expect(out.read()).toBe("abcd\n[output truncated after 4 bytes]");
  });
});

describe("exit code of a command killed by a signal", () => {
  it("never reports success when ssh2 gives a null exit code", async () => {
    const { fake, client } = setup();
    fake.execOutput = { stdout: [], code: null, signal: "KILL" };
    const conn = await client.connect(baseConfig);
    const result = await conn.exec("sleep 100");
    expect(result.exitCode).toBe(137);
  });

  it("maps signal names (with or without the SIG prefix) to 128 + signal number", () => {
    expect(resolveExitCode({ code: null, signal: "TERM" })).toBe(143);
    expect(resolveExitCode({ code: null, signal: "SIGSEGV" })).toBe(139);
  });

  it("falls back to 255 when neither code nor a known signal is reported", () => {
    expect(resolveExitCode({ code: null })).toBe(255);
    expect(resolveExitCode({ code: null, signal: "NOPE" })).toBe(255);
  });

  it("keeps a real exit code untouched, including 0", () => {
    expect(resolveExitCode({ code: 0 })).toBe(0);
    expect(resolveExitCode({ code: 7, signal: "TERM" })).toBe(7);
  });
});
