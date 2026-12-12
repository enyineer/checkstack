import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { entityRef, entityRefArray } from "./entity-ref";
import {
  RUN_SUBJECT_SYSTEMS_MAX,
  anyTriggerProvidesSubject,
  mergeRunSubjects,
  normaliseRunSubject,
  runSubjectScope,
  subjectFromScope,
  subjectProvisionOfJsonSchema,
} from "./run-subject";

const json = (schema: z.ZodType) => z.toJSONSchema(schema) as Record<string, unknown>;

describe("run subject", () => {
  it("normalises: dedupes, drops non-strings, caps, keeps an environment", () => {
    expect(normaliseRunSubject({ systems: ["a", "a", "", 3, "b"], environment: "e" })).toEqual({
      systems: ["a", "b"],
      environment: "e",
    });
    expect(normaliseRunSubject(null)).toEqual({ systems: [] });
    const many = Array.from({ length: RUN_SUBJECT_SYSTEMS_MAX + 5 }, (_, i) => `s${i}`);
    expect(normaliseRunSubject({ systems: many }).systems).toHaveLength(RUN_SUBJECT_SYSTEMS_MAX);
  });

  it("is exposed in scope as subject.systems / subject.system and read back", () => {
    const scope = runSubjectScope({ systems: ["a", "b"], environment: "e" });
    expect(scope).toMatchObject({ systems: ["a", "b"], system: "a", environment: "e" });
    expect(subjectFromScope({ subject: scope })).toEqual({ systems: ["a", "b"], environment: "e" });
    expect(subjectFromScope({})).toEqual({ systems: [] });
    expect(runSubjectScope({ systems: [] }).system).toBeNull();
  });

  it("merges for set_subject mode add", () => {
    expect(mergeRunSubjects({ systems: ["a"] }, { systems: ["b", "a"] })).toEqual({ systems: ["a", "b"] });
  });
});

describe("subjectProvisionOfJsonSchema", () => {
  it("derives one / many / none from the payload's system refs", () => {
    expect(subjectProvisionOfJsonSchema(json(z.object({ systemId: entityRef("catalog.system") })))).toBe("one");
    expect(
      subjectProvisionOfJsonSchema(json(z.object({ systemIds: entityRefArray("catalog.system") }))),
    ).toBe("many");
    expect(
      subjectProvisionOfJsonSchema(
        json(z.object({ a: entityRef("catalog.system"), b: entityRef("catalog.system") })),
      ),
    ).toBe("many");
    expect(subjectProvisionOfJsonSchema(json(z.object({ systemId: z.string() })))).toBe("none");
    expect(
      subjectProvisionOfJsonSchema(json(z.object({ environmentId: entityRef("catalog.environment") }))),
    ).toBe("none");
  });

  it("anyTriggerProvidesSubject", () => {
    expect(anyTriggerProvidesSubject(["none", undefined])).toBe(false);
    expect(anyTriggerProvidesSubject(["none", "many"])).toBe(true);
  });
});
