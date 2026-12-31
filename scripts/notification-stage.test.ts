import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { findMissingStages, type MissingStage } from "./notification-stage.logic";

/**
 * Guard: every in-tree sender of a followed notification says whether it is a
 * recovery, so a channel that leaves recoveries out can tell. See
 * `notification-stage.logic.ts`.
 */

const ROOT = join(import.meta.dir, "..");

describe("notification senders name their stage", () => {
  test("every notifyFollowers input sets stage or says why not", async () => {
    const offenders: MissingStage[] = [];
    let senders = 0;
    for (const pattern of ["core/*-backend/src/**/*.ts", "plugins/*-backend/src/**/*.ts"]) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|d)\.ts$/.test(file) || file.includes("/generated/")) continue;
        const source = readFileSync(join(ROOT, file), "utf8");
        // The notification service receives and forwards; it sends nothing of its own.
        if (file.startsWith("core/notification-backend/")) continue;
        if (!source.includes("alertTypeId")) continue;
        senders++;
        offenders.push(...findMissingStages({ file, source }));
      }
    }
    expect(senders).toBeGreaterThan(15);
    expect(offenders.map((o) => `${o.file}:${o.line} ${o.problem}`)).toEqual([]);
  });
});

describe("findMissingStages", () => {
  const problems = (source: string) =>
    findMissingStages({ file: "x.ts", source }).map((o) => o.problem);

  test("flags a sender without a stage", () => {
    expect(problems(`send({ alertTypeId: a.id, about: [], title: "Recovered" });`)).toEqual([
      "no stage",
    ]);
  });

  test("accepts a stage, or a reason for none", () => {
    expect(problems(`send({ alertTypeId: a.id, about: [], stage: "over" });`)).toEqual([]);
    expect(
      problems(`send({
  // notification-stage-none: a weekly summary
  alertTypeId: a.id,
  about: [],
});`),
    ).toEqual([]);
  });

  test("a problem kind takes the stage from problemMessageStage", () => {
    const sender = (stage: string) =>
      `function f(context: ProblemNotifyContext<K, E>) { return { alertTypeId: a.id, about: [], stage: ${stage} }; }`;
    expect(problems(sender(`"update"`))).toEqual(["stage not from problemMessageStage"]);
    expect(problems(sender("problemMessageStage({ message })"))).toEqual([]);
  });
});
