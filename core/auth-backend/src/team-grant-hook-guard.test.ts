/**
 * Guard: every auth-backend handler that changes which OBJECTS a team holds
 * a grant on emits `authGrantHooks.teamGrantsChanged`.
 *
 * Automation targets with a `teams` dimension resolve to the systems a team
 * holds grants on; the catalog subscribes to this hook to re-evaluate those
 * targets. A grant write that forgets the hook leaves outcome triggers and
 * conditions on stale membership until some other change happens - a silent
 * bug no unit test of the handler itself would notice.
 *
 * Deliberately NOT covered (no instance grant of a team changes):
 * `setCreateGrant` (type-level create capability), `setObjectPublic` (the
 * anonymous privacy marker) and `deleteObjectRelations` (the object itself is
 * gone; its owning plugin reports that membership change).
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Calls that add, move or remove a team's grant on an object. */
const GRANT_WRITES = [
  /tupleStore\.setTeamRelation\(/,
  /tupleStore\.removeTeamFromObject\(/,
  /tupleStore\.setOwner\(/,
  /tupleStore\.deleteTeamTuples\(/,
  // A raw delete of a team's tuples (e.g. deleting the team).
  /\.delete\(schema\.relationTuple\)[\s\S]{0,300}subjectType,\s*"team"/,
];

const HOOK = /authGrantHooks\.teamGrantsChanged/;

/** `os.<name>.handler(` blocks of a source file, up to the next one. */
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

describe("team grant writes emit teamGrantsChanged", () => {
  const dir = import.meta.dir;
  const files = readdirSync(dir).filter(
    (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"),
  );
  const writers = files.flatMap((file) =>
    handlerBlocks(readFileSync(join(dir, file), "utf8"))
      .filter(({ body }) => GRANT_WRITES.some((re) => re.test(body)))
      .map((block) => ({ file, ...block })),
  );

  test("the guard finds the known grant writers (it is not vacuous)", () => {
    const names = writers.map((w) => w.name);
    for (const known of ["writeRelation", "removeRelation", "setOwner", "deleteTeam"]) {
      expect(names).toContain(known);
    }
  });

  test("every grant-writing handler emits the hook", () => {
    const missing = writers
      .filter(({ body }) => !HOOK.test(body))
      .map(({ file, name }) => `${file}: ${name}`);
    expect(missing).toEqual([]);
  });
});
