import { describe, expect, it } from "bun:test";
import { personTargetIds, resolvePolicyPeople } from "./policy-people";

const policy = {
  levels: [
    {
      id: "l1",
      position: 0,
      timeoutMinutes: 5,
      callFlowId: null,
      targets: [
        { kind: "user" as const, id: "u1" },
        { kind: "schedule" as const, id: "s1" },
      ],
    },
    {
      id: "l2",
      position: 1,
      timeoutMinutes: 5,
      callFlowId: null,
      targets: [
        { kind: "user" as const, id: "u1" },
        { kind: "user" as const, id: "u2" },
        { kind: "team" as const, id: "t1" },
      ],
    },
  ],
};

describe("policy people", () => {
  it("collects each person target once", () => {
    expect(personTargetIds({ policy })).toEqual(["u1", "u2"]);
  });

  it("names people in one lookup and keeps deleted users as null names", async () => {
    const calls: string[][] = [];
    const people = await resolvePolicyPeople({
      policy,
      userNames: async ({ ids }) => {
        calls.push(ids);
        return new Map([["u1", "Hannah"]]);
      },
    });
    expect(calls).toEqual([["u1", "u2"]]);
    expect(people).toEqual([
      { userId: "u1", name: "Hannah" },
      { userId: "u2", name: null },
    ]);
  });

  it("skips the lookup when no person is targeted", async () => {
    const people = await resolvePolicyPeople({
      policy: { levels: [] },
      userNames: async () => {
        throw new Error("must not be called");
      },
    });
    expect(people).toEqual([]);
  });
});
