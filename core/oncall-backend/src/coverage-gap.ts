import type { TriageCoverageGap } from "@checkstack/triage-backend-api";
import type { OnCallResolver } from "./on-call";

/**
 * Home's gap for systems whose alerts go, right now, to somebody no channel
 * outside the app reaches: they would only see the alert when they look.
 */
export function createUnreachableOnCallCoverageGap({
  resolver,
  usersWithoutAlertChannel,
  now = () => new Date(),
}: {
  resolver: Pick<OnCallResolver, "peopleAlertedFor">;
  usersWithoutAlertChannel(args: { userIds: string[] }): Promise<string[]>;
  now?: () => Date;
}): TriageCoverageGap {
  return {
    id: "oncall.unreachable-people",
    label: "with on-call people no channel reaches",
    order: 40,
    describe: async ({ systemIds }) => {
      const alerted = await resolver.peopleAlertedFor({ systemIds, at: now() });
      const people = [...new Set([...alerted.values()].flat())];
      if (people.length === 0) return { systemIds: [] };
      const unreachable = new Set(
        await usersWithoutAlertChannel({ userIds: people }),
      );
      return {
        systemIds: systemIds.filter((systemId) =>
          alerted.get(systemId)?.some((userId) => unreachable.has(userId)),
        ),
      };
    },
  };
}
