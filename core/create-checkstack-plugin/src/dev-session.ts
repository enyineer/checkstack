/**
 * A running `bun run dev` of a plugin, driven the way an author uses it: start
 * it, open the page, save a file. Shared by the scaffold matrix.
 */
import { spawn } from "node:child_process";
import net from "node:net";
import type { Page } from "@playwright/test";
import type { FamilyId } from "@checkstack/scripts/scaffold";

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

/** Open the list of a select and leave it open. */
const openSelect = (page: Page, name: RegExp) => page.getByRole("combobox", { name }).click();
const click = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name }).first().click();

/**
 * How to reach a family's contribution on its host's page, after opening
 * `family.seeIt.path`. A family without an entry is on the page itself.
 */
export const REVEAL: Partial<Record<FamilyId, (args: { page: Page }) => Promise<void>>> = {
  "healthcheck-strategy": ({ page }) => click(page, "More types"),
  "automation-action": async ({ page }) => {
    await click(page, "Add step");
    await click(page, /^Actions/);
  },
  "cache-backend": ({ page }) => openSelect(page, /Cache provider/),
  "queue-backend": ({ page }) => openSelect(page, /Queue provider/),
  "status-widget": async ({ page }) => {
    await page.getByLabel("Title").first().fill("Matrix");
    await click(page, "Create status page");
    await openSelect(page, /Add a block/);
  },
  "dashboard-widget": async ({ page }) => {
    await click(page, "New dashboard");
    await page.getByLabel(/^Title/).fill("Matrix");
    await openSelect(page, /System/);
    await page.getByRole("option", { name: /No system/ }).click();
    await click(page, /^Blank/);
    await click(page, "Create dashboard");
    await click(page, /Add panel/);
  },
};
