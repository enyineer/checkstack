import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * The connection string of the harness's e2e database (`checkstack_e2e`, or
 * `CHECKSTACK_E2E_DB_NAME`): `DATABASE_URL` from the env (set by
 * `with-e2e-postgres.ts`) or from the repo `.env`. For specs that must put a
 * row where no public API reaches (a verified custom-domain flag, a historic
 * run).
 */
export function e2eDatabaseUrl(): string {
  const base = process.env.DATABASE_URL ?? readEnvDatabaseUrl();
  if (!base) {
    throw new Error(
      "No DATABASE_URL: run the e2e harness or keep DATABASE_URL in the repo .env.",
    );
  }
  const url = new URL(base);
  url.pathname = `/${process.env.CHECKSTACK_E2E_DB_NAME ?? "checkstack_e2e"}`;
  return url.toString();
}

function readEnvDatabaseUrl(): string | undefined {
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(dir, ".env");
    if (existsSync(candidate)) {
      for (const raw of readFileSync(candidate, "utf8").split("\n")) {
        const line = raw.trim().replace(/^export\s+/, "");
        if (!line.startsWith("DATABASE_URL=")) continue;
        return line
          .slice("DATABASE_URL=".length)
          .trim()
          .replaceAll(/^["']|["']$/g, "");
      }
      return undefined;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}
