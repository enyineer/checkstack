import { describe, expect, it } from "bun:test";
import { bootstrapNotificationTargets } from "./notification-bootstrap";

const named = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, name: `${prefix}${i}` }));

const run = async ({ failTarget }: { failTarget?: string } = {}) => {
  const sizes: number[] = [];
  const parents: string[] = [];
  const warnings: string[] = [];
  await bootstrapNotificationTargets({
    read: async () => ({
      systems: named("s", 2500),
      groups: named("g", 2),
      memberships: [{ systemId: "s0", groupId: "g0" }],
    }),
    notificationClient: {
      registerNotificationTarget: async () => ({ success: true }),
      upsertNotificationResources: async ({ targetTypeId, resources }) => {
        if (failTarget !== undefined && targetTypeId.endsWith(failTarget)) {
          throw new Error("unavailable");
        }
        sizes.push(resources.length);
        return { upserted: resources.length };
      },
      setNotificationResourceParents: async ({ childResourceKey }) => {
        parents.push(childResourceKey);
        return { success: true };
      },
    },
    logger: { debug: () => {}, warn: (message) => void warnings.push(message) },
  });
  return { sizes, parents, warnings };
};

describe("bootstrapNotificationTargets", () => {
  it("sends more than one call takes in parts", async () => {
    const { sizes, warnings } = await run();
    expect(sizes).toEqual([1000, 1000, 500, 2]);
    expect(warnings).toEqual([]);
  });

  it("goes on to the groups and their members when the systems fail", async () => {
    const { sizes, parents, warnings } = await run({ failTarget: "system" });
    expect(sizes).toEqual([2]);
    expect(parents).toEqual(["s0"]);
    expect(warnings).toHaveLength(1);
  });
});
