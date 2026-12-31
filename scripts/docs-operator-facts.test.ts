import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getPluginSchemaName } from "../core/drizzle-helper/src/index";

/**
 * What the user guide tells an operator to type at a running instance has to
 * exist there: the addresses to request and the database tables to edit.
 */
const ROOT = path.join(import.meta.dir, "..");
const GUIDE = "docs/src/content/docs/user-guide";
const read = (file: string): string => readFileSync(path.join(ROOT, file), "utf8");
const pages = [...new Bun.Glob(`${GUIDE}/**/*.{md,mdx}`).scanSync({ cwd: ROOT })];

describe("the user guide names what a running instance has", () => {
  it("every address of the local instance is one the server answers", () => {
    const server = read("core/backend/src/index.ts");
    const served = new Set(
      [...server.matchAll(/app\.get\("([^"*]+)"/g)].map((match) => match[1]),
    );
    const requested = pages.flatMap((file) =>
      [...read(file).matchAll(/http:\/\/localhost:3000(\/(?:api|\.checkstack)\/[\w./-]+)/g)].map(
        (match) => ({ file, address: match[1] }),
      ),
    );
    expect(requested.length).toBeGreaterThan(3);
    expect(requested.filter(({ address }) => !served.has(address))).toEqual([]);
  });

  it("every table of the sign-in database exists", () => {
    const schemaName = getPluginSchemaName("auth");
    const tables = new Set(
      [...read("core/auth-backend/src/schema.ts").matchAll(/pgTable\(\s*"(\w+)"/g)].map(
        (match) => match[1],
      ),
    );
    const named = pages.flatMap((file) =>
      [...read(file).matchAll(new RegExp(String.raw`\b${schemaName}\."?(\w+)"?`, "g"))].map(
        (match) => ({ file, table: match[1] ?? "" }),
      ),
    );
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter(({ table }) => !tables.has(table))).toEqual([]);
  });

  it("locking somebody out ends everything that gives access", () => {
    const faq = read(`${GUIDE}/troubleshooting/faq.md`);
    const section = faq.split("## How do I disable a compromised user?")[1]?.split("\n## ")[0];
    const lockOut = section?.split("If you want to keep the account")[1];
    // Roles, teams, running sessions and API applications give access
    // independently of each other.
    for (const control of [
      "Edit roles",
      "Sign out everywhere",
      "Remove manager",
      "Replace secret",
    ]) {
      expect(lockOut).toContain(`**${control}**`);
    }
  });
});
