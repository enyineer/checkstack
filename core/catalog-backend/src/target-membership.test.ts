import { afterEach, describe, expect, mock, test } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  notifyTargetMembershipChanged,
  setTargetMembershipNotifier,
  teamGrantChangeToMembership,
} from "./target-membership";

const logger = () =>
  ({
    warn: mock(() => {}),
    info: mock(() => {}),
    debug: mock(() => {}),
    error: mock(() => {}),
  }) as unknown as Logger & { warn: ReturnType<typeof mock> };

afterEach(() => setTargetMembershipNotifier(undefined));

describe("target membership notifier", () => {
  test("is a no-op until wired", async () => {
    await notifyTargetMembershipChanged({ dimension: "groups", ids: ["g1"] });
  });

  test("forwards a de-duplicated change in the shared schema shape", async () => {
    const notify = mock(async () => {});
    setTargetMembershipNotifier({ notify, logger: logger() });
    await notifyTargetMembershipChanged({
      dimension: "environments",
      ids: ["e1", "e1", "e2"],
    });
    expect(notify).toHaveBeenCalledTimes(1);
    const [change] = notify.mock.calls[0] as unknown as [
      { dimension: string; ids: string[]; occurredAt: string },
    ];
    expect(change.dimension).toBe("environments");
    expect(change.ids).toEqual(["e1", "e2"]);
    expect(typeof change.occurredAt).toBe("string");
  });

  test("skips an empty change", async () => {
    const notify = mock(async () => {});
    setTargetMembershipNotifier({ notify, logger: logger() });
    await notifyTargetMembershipChanged({ dimension: "groups", ids: [] });
    expect(notify).not.toHaveBeenCalled();
  });

  test("never fails the write it follows; logs instead", async () => {
    const log = logger();
    setTargetMembershipNotifier({
      notify: async () => {
        throw new Error("bus down");
      },
      logger: log,
    });
    await notifyTargetMembershipChanged({ dimension: "groups", ids: ["g1"] });
    expect(log.warn).toHaveBeenCalledTimes(1);
  });
});

describe("teamGrantChangeToMembership", () => {
  test("a grant on a system or group moves systems in or out of the team target", () => {
    expect(
      teamGrantChangeToMembership({
        teamIds: ["t1", "t1"],
        objectType: catalogResourceTypes.system,
        objectIds: ["s1"],
      }),
    ).toEqual({ dimension: "teams", ids: ["t1"] });
    expect(
      teamGrantChangeToMembership({
        teamIds: ["t2"],
        objectType: catalogResourceTypes.group,
        objectIds: ["g1"],
      }),
    ).toEqual({ dimension: "teams", ids: ["t2"] });
  });

  test("a deleted team (no object type) counts", () => {
    expect(
      teamGrantChangeToMembership({ teamIds: ["t3"], objectIds: [] }),
    ).toEqual({ dimension: "teams", ids: ["t3"] });
  });

  test("a grant on another type does not", () => {
    expect(
      teamGrantChangeToMembership({
        teamIds: ["t1"],
        objectType: "incident.incident",
        objectIds: ["i1"],
      }),
    ).toBeUndefined();
  });
});
