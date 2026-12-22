/**
 * A running `bun run dev` of a plugin, driven the way an author uses it: start
 * it, open the page, save a file. Shared by the scaffold matrices.
 */
import { spawn } from "node:child_process";
import net from "node:net";

export interface DevSession {
  /** The page an author opens. */
  appUrl: string;
  /** Everything printed so far. */
  output(): string;
  /** Resolves when `text` appears after `from` characters of output. */
  waitFor(args: { text: string; from?: number; timeoutMs?: number }): Promise<void>;
  stop(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const address = server.address();
      server.close(() =>
        address && typeof address === "object"
          ? resolve(address.port)
          : reject(new Error("no free port")),
      );
    });
  });
}

export async function startDevSession({
  cwd,
  env,
}: {
  /** The plugin's package (the workspace root forwards no flags). */
  cwd: string;
  env: NodeJS.ProcessEnv;
}): Promise<DevSession> {
  const [port, frontendPort] = [await freePort(), await freePort()];
  let output = "";
  const child = spawn(
    "bun",
    ["run", "dev", "--port", String(port), "--frontend-port", String(frontendPort)],
    // Its own process group, so `stop` reaches everything it started.
    { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true },
  );
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
  let exited = false;
  const exit = new Promise<void>((resolve) =>
    child.once("exit", () => {
      exited = true;
      resolve();
    }),
  );
  const signal = (name: NodeJS.Signals) => {
    try {
      if (child.pid !== undefined) process.kill(-child.pid, name);
    } catch {
      // Already gone.
    }
  };

  const session: DevSession = {
    appUrl: `http://localhost:${frontendPort}`,
    output: () => output,
    waitFor: async ({ text, from = 0, timeoutMs = 240_000 }) => {
      const deadline = Date.now() + timeoutMs;
      while (!output.slice(from).includes(text)) {
        if (exited) throw new Error(`The dev server exited:\n${output}`);
        if (Date.now() > deadline) {
          throw new Error(`The dev server never printed "${text}":\n${output}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    },
    stop: async () => {
      signal("SIGTERM");
      const timer = setTimeout(() => signal("SIGKILL"), 15_000);
      await exit;
      clearTimeout(timer);
      signal("SIGKILL");
    },
  };
  try {
    await session.waitFor({ text: "Ready:" });
  } catch (error) {
    await session.stop();
    throw error;
  }
  return session;
}
