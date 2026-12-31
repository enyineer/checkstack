import { expect, test } from "bun:test";
import { createUnreachableOnCallCoverageGap } from "./coverage-gap";

const gapFor = (
  usersWithoutAlertChannel: (args: { userIds: string[] }) => Promise<string[]>,
) =>
  createUnreachableOnCallCoverageGap({
    resolver: {
      peopleAlertedFor: async () =>
        new Map([
          ["sys-1", ["ann", "bob"]],
          ["sys-2", ["ann"]],
        ]),
    },
    usersWithoutAlertChannel,
  });
const input = {
  systemIds: ["sys-1", "sys-2", "sys-3"],
  principal: { type: "user" as const, id: "u", accessRules: [] },
};

test("lists the systems whose alerts go to somebody no channel reaches", async () => {
  const asked: string[][] = [];
  const gap = gapFor(async ({ userIds }) => {
    asked.push(userIds);
    return ["bob"];
  });
  expect(await gap.describe(input)).toEqual({ systemIds: ["sys-1"] });
  // One question for all systems.
  expect(asked).toEqual([["ann", "bob"]]);
});

test("a check that fails is not reported as nothing missing", async () => {
  const gap = gapFor(async () => {
    throw new Error("notifications are down");
  });
  await expect(gap.describe(input)).rejects.toThrow("notifications are down");
});
