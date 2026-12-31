import { withGuardedAddress } from "@checkstack/net-probe-utils";
import { constants } from "node:os";
import { Client } from "ssh2";
import type { SshCommandResult } from "./transport-client";
import {
  formatHostKeyFingerprint,
  hostKeyMatches,
  type HostKeyFingerprint,
} from "./host-key";

/** Max bytes buffered per output stream (stdout / stderr) of one command. */
export const SSH_MAX_OUTPUT_BYTES = 1024 * 1024;

export interface SshConnection {
  exec(command: string): Promise<SshCommandResult>;
  end(): void;
}

export interface SshConnectConfig {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  readyTimeout: number;
  /**
   * Optional pinned host-key fingerprint. When set, the handshake is rejected
   * unless the server's host key matches. Unset = accept any host key (the
   * historical behavior).
   */
  hostKeyFingerprint?: HostKeyFingerprint;
  /** Aborted by the executor on a hard timeout; destroys the connection. */
  signal?: AbortSignal;
}

export interface SshClient {
  connect(config: SshConnectConfig): Promise<SshConnection>;
}

/**
 * The exit code to report for a finished command. A command killed by a signal
 * has no exit code (ssh2 passes `null`); it must NOT look like success, so it
 * maps to the shell convention `128 + signal number` (255 when the signal is
 * unknown or not reported).
 */
export function resolveExitCode({
  code,
  signal,
}: {
  code: number | null | undefined;
  signal?: string | null;
}): number {
  if (typeof code === "number") return code;
  const name = signal?.toUpperCase().replace(/^SIG/, "");
  const number = name
    ? (constants.signals as Record<string, number | undefined>)[`SIG${name}`]
    : undefined;
  return number === undefined ? 255 : 128 + number;
}

/**
 * Accumulates a stream's chunks up to `maxBytes`, dropping the rest, so a
 * command that floods stdout/stderr cannot exhaust the process's memory.
 */
export function createBoundedOutput({
  maxBytes = SSH_MAX_OUTPUT_BYTES,
}: { maxBytes?: number } = {}): {
  push(chunk: Buffer): void;
  read(): string;
} {
  const chunks: Buffer[] = [];
  let size = 0;
  let truncated = false;
  return {
    push(chunk) {
      if (size >= maxBytes) {
        truncated = true;
        return;
      }
      const room = maxBytes - size;
      if (chunk.length > room) {
        chunks.push(chunk.subarray(0, room));
        size = maxBytes;
        truncated = true;
        return;
      }
      chunks.push(chunk);
      size += chunk.length;
    },
    read() {
      const text = Buffer.concat(chunks).toString().trim();
      return truncated
        ? `${text}\n[output truncated after ${maxBytes} bytes]`
        : text;
    },
  };
}

/**
 * The production SSH client, backed by `ssh2`. `createClient` is injectable
 * so tests can drive the handshake / host-key verification without a server.
 */
export function createSsh2Client({
  createClient = () => new Client(),
  maxOutputBytes = SSH_MAX_OUTPUT_BYTES,
}: {
  createClient?: () => Client;
  maxOutputBytes?: number;
} = {}): SshClient {
  return {
    connect(config) {
      const dial = (ip: string) =>
        new Promise<SshConnection>((resolve, reject) => {
        const client = createClient();
        let settled = false;
        let hostKeyMismatch: string | undefined;

        const onAbort = () => {
          client.destroy();
          if (!settled) {
            settled = true;
            reject(new Error("SSH connection aborted (run timed out)"));
          }
        };
        if (config.signal?.aborted) {
          reject(new Error("SSH connection aborted (run timed out)"));
          return;
        }
        config.signal?.addEventListener("abort", onAbort, { once: true });

        client.on("ready", () => {
          if (settled) return;
          settled = true;
          resolve({
            exec(command: string): Promise<SshCommandResult> {
              return new Promise((execResolve, execReject) => {
                client.exec(command, (err, stream) => {
                  if (err) {
                    execReject(err);
                    return;
                  }

                  const stdout = createBoundedOutput({
                    maxBytes: maxOutputBytes,
                  });
                  const stderr = createBoundedOutput({
                    maxBytes: maxOutputBytes,
                  });

                  stream.on("data", (data: Buffer) => stdout.push(data));
                  stream.stderr.on("data", (data: Buffer) =>
                    stderr.push(data),
                  );

                  stream.on("close", (code: number | null, signal?: string | null) => {
                    execResolve({
                      exitCode: resolveExitCode({ code, signal }),
                      stdout: stdout.read(),
                      stderr: stderr.read(),
                    });
                  });

                  stream.on("error", execReject);
                });
              });
            },
            end() {
              config.signal?.removeEventListener("abort", onAbort);
              client.end();
            },
          });
        });

        client.on("error", (error: Error) => {
          if (settled) return;
          settled = true;
          config.signal?.removeEventListener("abort", onAbort);
          // Make sure a failed / timed-out handshake never leaves the socket
          // open behind us.
          client.destroy();
          reject(hostKeyMismatch ? new Error(hostKeyMismatch) : error);
        });

        const pinned = config.hostKeyFingerprint;
        client.connect({
          host: ip,
          port: config.port,
          username: config.username,
          password: config.password,
          privateKey: config.privateKey,
          passphrase: config.passphrase,
          readyTimeout: config.readyTimeout,
          ...(pinned
            ? {
                hostVerifier: (key: Buffer): boolean => {
                  if (hostKeyMatches({ key, fingerprint: pinned })) {
                    return true;
                  }
                  hostKeyMismatch =
                    `SSH host key verification failed: server presented ` +
                    `${formatHostKeyFingerprint({ key, algorithm: pinned.algorithm })}, ` +
                    `which does not match the configured host key fingerprint.`;
                  return false;
                },
              }
            : {}),
        });
      });
      // Resolved and checked once; the client dials that address.
      return withGuardedAddress({
        host: config.host,
        attempt: ({ ip }) => dial(ip),
      });
    },
  };
}
