import { Client as SshClient } from "ssh2";

/** Result of one remote command, shaped like the SSH transport client's. */
export interface SshExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface SshExecClient {
  /** Runs `command` on the remote host; a non-zero exit code is a normal result. */
  client: { exec(command: string): Promise<SshExecResult> };
  close(): void;
}

/**
 * Connect to an SSH server with a password and return a minimal command
 * runner. Integration tests of collectors that run shell commands (hardware,
 * ...) use it instead of importing the SSH strategy package, so a collector
 * plugin does not depend on another plugin's backend just to get a client.
 */
export function connectSshExecClient({
  host,
  port,
  username,
  password,
  timeout = 20_000,
}: {
  host: string;
  port: number;
  username: string;
  password: string;
  timeout?: number;
}): Promise<SshExecClient> {
  return new Promise((resolve, reject) => {
    const connection = new SshClient();
    connection
      .on("ready", () => {
        resolve({
          client: {
            exec: (command) =>
              new Promise<SshExecResult>((done, fail) => {
                connection.exec(command, (error, stream) => {
                  if (error) {
                    fail(error);
                    return;
                  }
                  let stdout = "";
                  let stderr = "";
                  stream.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
                  stream.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
                  stream.on("close", (code: number | null) => {
                    // Trim like the production client (healthcheck-ssh-backend ssh2-client.ts),
                    // so collectors parse the same output here as in a real run.
                    done({ exitCode: code ?? 0, stdout: stdout.trim(), stderr: stderr.trim() });
                  });
                });
              }),
          },
          close: () => connection.end(),
        });
      })
      .on("error", reject)
      .connect({ host, port, username, password, readyTimeout: timeout });
  });
}
