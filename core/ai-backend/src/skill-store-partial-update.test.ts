import { describe, expect, it } from "bun:test";
import { aiContract } from "@checkstack/ai-common";
import { createAiSkillStore } from "./skill-store";

/**
 * `updateSkill` through its real input: a field the caller leaves out is not
 * written, so the stored value stays.
 */
describe("updateSkill keeps the fields it leaves out", () => {
  it("renaming a skill writes only the name", async () => {
    const sets: Array<Record<string, unknown>> = [];
    const chain: Record<string, unknown> = {
      where: () => chain,
      returning: () => Promise.resolve([]),
      set: (values: Record<string, unknown>) => {
        sets.push(values);
        return chain;
      },
    };
    const store = createAiSkillStore({ db: { update: () => chain } as never });
    const input = aiContract.updateSkill["~orpc"].inputSchema!.parse({
      id: "11111111-1111-4111-8111-111111111111",
      name: "Triage helper",
    }) as Parameters<typeof store.update>[0];
    await store.update({ ...input, ownerId: "u1" });
    const written = { ...sets[0]! };
    delete written.updatedAt;
    expect(written).toEqual({ name: "Triage helper" });
  });
});
