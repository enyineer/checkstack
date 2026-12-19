import { describe, expect, test } from "bun:test";
import type { LayerInput } from "@checkstack/oncall-common";
import {
  duplicateParticipantIssue,
  type ProviderLookup,
  participantIdsOf,
  policyTargetsOf,
  providerChangeIssue,
  scheduleInputIssue,
} from "./validation";

const layer = (participants: string[], name = "Primary"): LayerInput => ({
  name,
  startDate: "2026-01-05",
  handoffTime: "09:00",
  rotationLength: 1,
  rotationUnit: "weeks",
  simultaneous: false,
  participants,
  restrictions: [],
});

const PROVIDERS: Record<string, ReturnType<ProviderLookup>> = {
  "oncall.native": { kind: "builtin", mirrorsSchedules: true },
  "oncall-goalert.goalert": { kind: "external", mirrorsSchedules: true },
  "pagerduty.alerts-only": { kind: "external", mirrorsSchedules: false },
  "oncall-pagerduty.pagerduty": { kind: "external", mirrorsSchedules: true },
};
const lookupProvider: ProviderLookup = (id) => PROVIDERS[id];

describe("scheduleInputIssue", () => {
  test("a native schedule needs no external id and takes layers", () => {
    expect(
      scheduleInputIssue({
        providerId: "oncall.native",
        externalScheduleId: undefined,
        layers: [layer(["a"])],
        lookupProvider,
      }),
    ).toBeNull();
  });

  test("an unknown provider is refused", () => {
    expect(
      scheduleInputIssue({
        providerId: "pagerduty.missing",
        externalScheduleId: "X",
        layers: [],
        lookupProvider,
      }),
    ).toContain("not installed");
  });

  test("a provider that serves no schedules cannot be mirrored", () => {
    expect(
      scheduleInputIssue({
        providerId: "pagerduty.alerts-only",
        externalScheduleId: "X",
        layers: [],
        lookupProvider,
      }),
    ).toContain("does not serve schedules");
  });

  test("a native schedule must not name an external schedule", () => {
    expect(
      scheduleInputIssue({
        providerId: "oncall.native",
        externalScheduleId: "X",
        layers: [],
        lookupProvider,
      }),
    ).toContain("no external schedule id");
  });

  test("an external schedule needs its external id and carries no layers", () => {
    expect(
      scheduleInputIssue({
        providerId: "oncall-goalert.goalert",
        externalScheduleId: undefined,
        layers: [],
        lookupProvider,
      }),
    ).toContain("Pick the schedule");
    expect(
      scheduleInputIssue({
        providerId: "oncall-goalert.goalert",
        externalScheduleId: "abc",
        layers: [layer(["a"])],
        lookupProvider,
      }),
    ).toContain("managed there");
    expect(
      scheduleInputIssue({
        providerId: "oncall-goalert.goalert",
        externalScheduleId: "abc",
        layers: [],
        lookupProvider,
      }),
    ).toBeNull();
  });
});

describe("layer participants", () => {
  test("participantIdsOf lists each user once", () => {
    expect(
      participantIdsOf({
        layers: [layer(["a", "b"]), layer(["b", "c"], "Second")],
      }),
    ).toEqual(["a", "b", "c"]);
  });

  test("the same person twice in one layer is refused, in two layers is fine", () => {
    expect(
      duplicateParticipantIssue({ layers: [layer(["a", "a"])] }),
    ).toContain("twice");
    expect(
      duplicateParticipantIssue({
        layers: [layer(["a"]), layer(["a"], "Second")],
      }),
    ).toBeNull();
  });
});

describe("policyTargetsOf", () => {
  test("groups the distinct targets by kind", () => {
    expect(
      policyTargetsOf({
        levels: [
          {
            timeoutMinutes: 5,
            callFlowId: null,
            targets: [
              { kind: "schedule", id: "s1" },
              { kind: "user", id: "u1" },
            ],
          },
          {
            timeoutMinutes: 5,
            callFlowId: null,
            targets: [
              { kind: "schedule", id: "s1" },
              { kind: "team", id: "t1" },
            ],
          },
        ],
      }),
    ).toEqual({ scheduleIds: ["s1"], userIds: ["u1"], teamIds: ["t1"] });
  });
});

describe("providerChangeIssue (editing a mirrored schedule)", () => {
  const base = {
    currentProviderId: "oncall-goalert.goalert",
    providerConfigRef: "conn-2",
    externalScheduleId: "ext-9",
    lookupProvider,
  };
  const PAGERDUTY = "oncall-pagerduty.pagerduty";
  test("no provider in the request, or the same one, is no change", () => {
    expect(
      providerChangeIssue({ ...base, requestedProviderId: undefined }),
    ).toBeNull();
    expect(
      providerChangeIssue({
        ...base,
        requestedProviderId: "oncall-goalert.goalert",
      }),
    ).toBeNull();
  });
  test("moving between external providers needs the new connection and schedule", () => {
    expect(
      providerChangeIssue({ ...base, requestedProviderId: PAGERDUTY }),
    ).toBeNull();
    expect(
      providerChangeIssue({
        ...base,
        requestedProviderId: PAGERDUTY,
        providerConfigRef: undefined,
      }),
    ).toContain("needs its connection");
    expect(
      providerChangeIssue({
        ...base,
        requestedProviderId: PAGERDUTY,
        externalScheduleId: null,
      }),
    ).toContain("needs its connection");
  });
  test("never between built-in and mirrored, in either direction", () => {
    expect(
      providerChangeIssue({ ...base, requestedProviderId: "oncall.native" }),
    ).toContain("cannot switch");
    expect(
      providerChangeIssue({
        ...base,
        currentProviderId: "oncall.native",
        requestedProviderId: "oncall-goalert.goalert",
      }),
    ).toContain("cannot switch");
  });
});
