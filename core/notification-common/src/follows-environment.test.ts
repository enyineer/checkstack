import { describe, expect, it } from "bun:test";
import {
  FOLLOW_EVERYTHING,
  coversEnvironment,
  decideFollow,
  followButtonStatus,
  refKey,
  type FollowGraph,
  type FollowImportance,
  type FollowRef,
  type FollowSetting,
} from "./follows";

/**
 * GUARD (resolution-3 section 9): an environment-narrowed follow does not
 * cover other environments; it is skipped for them and NEVER mutes them. On
 * each path the nearest COVERING setting decides; any delivering path wins.
 */
const payments: FollowRef = { targetTypeId: "catalog.system", resourceKey: "payments-api" };
const graph: FollowGraph = { parentsOf: () => [] }; // payments-api hangs under everything
const ALERT = "healthcheck.status";

const follow = (over: Partial<FollowSetting> = {}): FollowSetting => ({
  mode: "follow",
  alertTypeIds: null,
  minImportance: "info",
  ...over,
});
const mute = (over: Partial<FollowSetting> = {}): FollowSetting => ({
  ...follow(over),
  mode: "mute",
});

function delivered({
  settings,
  environmentId,
  importance = "info",
}: {
  settings: Array<[FollowRef, FollowSetting]>;
  environmentId: string | null;
  importance?: FollowImportance;
}): boolean {
  const byKey = new Map(settings.map(([ref, setting]) => [refKey(ref), setting]));
  return (
    decideFollow({
      subject: payments,
      graph,
      settingOf: (ref) => byKey.get(refKey(ref)),
      alertTypeId: ALERT,
      importance,
      environmentId,
    }).result === "deliver"
  );
}

describe("GUARD: environment filter on follows (the five overlap rows)", () => {
  const rows: Array<{
    name: string;
    settings: Array<[FollowRef, FollowSetting]>;
    environmentId: string;
    importance?: FollowImportance;
    expected: boolean;
  }> = [
    {
      name: "Everything (all) + payments-api (Production only): staging alert",
      settings: [
        [FOLLOW_EVERYTHING, follow()],
        [payments, follow({ environmentIds: ["production"] })],
      ],
      environmentId: "staging",
      expected: true,
    },
    {
      name: "payments-api (Production only), nothing broader: staging alert",
      settings: [[payments, follow({ environmentIds: ["production"] })]],
      environmentId: "staging",
      expected: false,
    },
    {
      name: "Everything (all) + mute payments-api, Staging only: staging alert",
      settings: [
        [FOLLOW_EVERYTHING, follow()],
        [payments, mute({ environmentIds: ["staging"] })],
      ],
      environmentId: "staging",
      expected: false,
    },
    {
      name: "Everything (Production only) + payments-api (all): staging alert",
      settings: [
        [FOLLOW_EVERYTHING, follow({ environmentIds: ["production"] })],
        [payments, follow()],
      ],
      environmentId: "staging",
      expected: true,
    },
    {
      name: "payments-api (Production only, min critical) + Everything (all, info): production info alert",
      settings: [
        [payments, follow({ environmentIds: ["production"], minImportance: "critical" })],
        [FOLLOW_EVERYTHING, follow()],
      ],
      environmentId: "production",
      importance: "info",
      expected: false,
    },
  ];
  for (const row of rows) {
    it(row.name, () => {
      expect(
        delivered({
          settings: row.settings,
          environmentId: row.environmentId,
          ...(row.importance ? { importance: row.importance } : {}),
        }),
      ).toBe(row.expected);
    });
  }
});

describe("notifications not tied to an environment", () => {
  it("an env-narrowed follow covers them by default", () => {
    expect(
      delivered({
        settings: [[payments, follow({ environmentIds: ["production"] })]],
        environmentId: null,
      }),
    ).toBe(true);
  });
  it("unless 'also problems not tied to an environment' is off", () => {
    expect(
      delivered({
        settings: [[payments, follow({ environmentIds: ["production"], includeUnscoped: false })]],
        environmentId: null,
      }),
    ).toBe(false);
  });
  it("coversEnvironment: unknown environment is covered (button view)", () => {
    expect(
      coversEnvironment({ setting: { environmentIds: ["x"] }, environmentId: undefined }),
    ).toBe(true);
  });
});

describe("GUARD: Follow button status and dispatch agree", () => {
  it("both read decideFollow, so an all-env follow shows following and delivers", () => {
    const settings = new Map([[refKey(payments), follow({ environmentIds: ["production"] })]]);
    const forButton = decideFollow({
      subject: payments,
      graph,
      settingOf: (ref) => settings.get(refKey(ref)),
      alertTypeId: ALERT,
    });
    const status = followButtonStatus({
      state: {
        ...payments,
        direct: settings.get(refKey(payments)) ?? null,
        alertTypes: [
          {
            alertTypeId: ALERT,
            state: forButton.result === "deliver" ? "following" : "off",
          },
        ],
      },
    });
    expect(status.kind).toBe("following");
    // Dispatch for the covered environment agrees with the button.
    expect(
      decideFollow({
        subject: payments,
        graph,
        settingOf: (ref) => settings.get(refKey(ref)),
        alertTypeId: ALERT,
        importance: "info",
        environmentId: "production",
      }).result,
    ).toBe(forButton.result);
  });
});
