/**
 * Guard: every auth-backend handler that changes a team's grants also drops
 * the cached team read sets (`authCache.invalidateTeamReadable`).
 *
 * `filterTeamReadable` (the team principal behind team notification channels)
 * serves a team's read set from the shared cache. A grant write that forgets
 * to invalidate it keeps delivering alerts to a team channel after the team
 * lost access, until the entry expires - a leak no handler unit test notices.
 * The writers are found the same way as in `team-grant-hook-guard.test.ts`:
 * every handler emitting `teamGrantsChanged` changed a team's grants.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const EMITS_GRANT_CHANGE = /authGrantHooks\.teamGrantsChanged/;
const INVALIDATES = /authCache\.invalidateTeamReadable\(/;

function handlerBlocks(source: string): Array<{ name: string; body: string }> {
  const re = /os\.(\w+)\.handler\(/g;
  const starts: Array<{ name: string; index: number }> = [];
  for (let m = re.exec(source); m; m = re.exec(source)) {
    starts.push({ name: m[1]!, index: m.index });
  }
  return starts.map((start, i) => ({
    name: start.name,
    body: source.slice(start.index, starts[i + 1]?.index ?? source.length),
  }));
}

describe("team grant writes invalidate the cached team read sets", () => {
  const dir = import.meta.dir;
  const files = readdirSync(dir).filter(
    (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"),
  );
  const writers = files.flatMap((file) =>
    handlerBlocks(readFileSync(join(dir, file), "utf8"))
      .filter(({ body }) => EMITS_GRANT_CHANGE.test(body))
      .map((block) => ({ file, ...block })),
  );

  test("the guard finds the known grant writers (it is not vacuous)", () => {
    const names = writers.map((w) => w.name);
    for (const known of ["writeRelation", "removeRelation", "setOwner", "deleteTeam"]) {
      expect(names).toContain(known);
    }
  });

  test("every grant-writing handler invalidates the team read sets", () => {
    const missing = writers
      .filter(({ body }) => !INVALIDATES.test(body))
      .map(({ file, name }) => `${file}: ${name}`);
    expect(missing).toEqual([]);
  });

  test("inheritance link changes invalidate the child type's team read sets", () => {
    const router = readFileSync(join(dir, "router.ts"), "utf8");
    expect(router).toMatch(
      /onLinksChanged\([\s\S]{0,300}invalidateTeamReadable\(childType\)/,
    );
  });
});
