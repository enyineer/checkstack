import { describe, expect, it } from "bun:test";
import {
  DEFAULT_CHANNEL_FILTER,
  type ChannelFilter,
  type FollowImportance,
  type NotificationStage,
} from "@checkstack/notification-common";
import { needsEarlierImportance, passesChannelFilter } from "./channel-filter";

const IMPORTANCES: FollowImportance[] = ["info", "warning", "critical"];
const STAGES: Array<NotificationStage | undefined> = [undefined, "opened", "update", "over"];
const FILTERS: ChannelFilter[] = (["on-call", "everything"] as const).flatMap((send) =>
  IMPORTANCES.flatMap((minImportance) =>
    [true, false].map((includeRecoveries) => ({ send, minImportance, includeRecoveries })),
  ),
);
const RANK = { info: 0, warning: 1, critical: 2 };

describe("passesChannelFilter", () => {
  it("never holds back an on-call alert, whatever the choice", () => {
    for (const filter of FILTERS) {
      for (const stage of STAGES) {
        for (const importance of IMPORTANCES) {
          expect(passesChannelFilter({ filter, urgency: "page", stage, importance })).toBe(true);
        }
      }
    }
  });

  it("follows the whole rule for every other combination", () => {
    for (const filter of FILTERS) {
      for (const stage of STAGES) {
        for (const importance of IMPORTANCES) {
          for (const earlierImportance of [undefined, ...IMPORTANCES]) {
            const meets = (value: FollowImportance) => RANK[value] >= RANK[filter.minImportance];
            const expected =
              filter.send === "everything" &&
              (stage === "over"
                ? filter.includeRecoveries &&
                  (earlierImportance === undefined || meets(importance) || meets(earlierImportance))
                : meets(importance));
            expect({
              filter,
              stage,
              importance,
              earlierImportance,
              passes: passesChannelFilter({
                filter,
                urgency: "normal",
                stage,
                importance,
                earlierImportance,
              }),
            }).toEqual({ filter, stage, importance, earlierImportance, passes: expected });
          }
        }
      }
    }
  });

  it("sends everything by default", () => {
    for (const stage of STAGES) {
      expect(
        passesChannelFilter({
          filter: DEFAULT_CHANNEL_FILTER,
          urgency: "normal",
          stage,
          importance: "info",
        }),
      ).toBe(true);
    }
  });

  it("asks for the earlier importance only when it can change the answer", () => {
    const critical: ChannelFilter = { send: "everything", minImportance: "critical", includeRecoveries: true };
    const base = { filter: critical, urgency: "normal", stage: "over", importance: "info" } as const;
    expect(needsEarlierImportance(base)).toBe(true);
    expect(needsEarlierImportance({ ...base, filter: DEFAULT_CHANNEL_FILTER })).toBe(false);
    expect(needsEarlierImportance({ ...base, stage: "update" })).toBe(false);
    expect(needsEarlierImportance({ ...base, urgency: "page" })).toBe(false);
    expect(needsEarlierImportance({ ...base, filter: { ...critical, includeRecoveries: false } })).toBe(false);
    expect(needsEarlierImportance({ ...base, filter: { ...critical, send: "on-call" } })).toBe(false);
  });
});
