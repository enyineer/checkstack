import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Guard: Checkstack teams are created and changed ONLY by the explicit admin
 * action (`applyTeamSync`, called from the router). A catalog sync (the
 * provider-sync hook in index.ts) once created duplicate teams with nobody
 * clicking "Apply sync"; this keeps every other call site out.
 */
describe("team sync is applied only on explicit request", () => {
  it("only the router calls applyTeamSync", () => {
    const dir = import.meta.dir;
    const offenders: string[] = [];
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".ts") || file.includes(".test.")) continue;
      if (file === "router.ts" || file === "team-sync.ts") continue;
      const source = readFileSync(path.join(dir, file), "utf8");
      if (/applyTeamSync/.test(source.replaceAll(/\/\/.*$/gm, ""))) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
