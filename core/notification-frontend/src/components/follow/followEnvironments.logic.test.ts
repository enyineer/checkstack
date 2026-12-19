import { describe, expect, it } from "bun:test";
import type { FollowSetting, FollowState } from "@checkstack/notification-common";
import {
  environmentChoiceOf,
  stillReachesLines,
  toggleEnvironment,
  withEnvironments,
} from "./followEnvironments.logic";

const follow: FollowSetting = { mode: "follow", alertTypeIds: null, minImportance: "info" };
const environments = [
  { id: "prod", label: "Production" },
  { id: "staging", label: "Staging" },
];
const everything = { targetTypeId: "notification.everything", resourceKey: "all", label: "Everything" };
const inherited: FollowState["inheritedByEnvironment"] = [
  { environmentId: "prod", alertTypes: [{ alertTypeId: "a", state: "following", via: everything }] },
  { environmentId: "staging", alertTypes: [{ alertTypeId: "a", state: "following", via: everything }] },
  { environmentId: null, alertTypes: [{ alertTypeId: "a", state: "off" }] },
];

describe("environment choice", () => {
  it("defaults to all environments and include env-less", () => {
    expect(environmentChoiceOf({ direct: null })).toEqual({ environmentIds: null, includeUnscoped: true });
  });

  it("narrowing keeps the rest of the setting", () => {
    const next = withEnvironments({
      direct: { ...follow, minImportance: "warning" },
      choice: { environmentIds: ["prod", "prod"], includeUnscoped: false },
    });
    expect(next).toEqual({
      mode: "follow",
      alertTypeIds: null,
      minImportance: "warning",
      environmentIds: ["prod"],
      includeUnscoped: false,
    });
  });

  it("an empty Only list falls back to all environments", () => {
    expect(withEnvironments({ direct: follow, choice: { environmentIds: [], includeUnscoped: false } })).toEqual({
      ...follow,
      environmentIds: null,
      includeUnscoped: true,
    });
  });

  it("toggles one environment", () => {
    const choice = toggleEnvironment({
      choice: { environmentIds: null, includeUnscoped: true },
      environmentId: "prod",
      on: true,
    });
    expect(choice.environmentIds).toEqual(["prod"]);
    expect(toggleEnvironment({ choice, environmentId: "prod", on: false }).environmentIds).toEqual([]);
  });
});

describe("still reaches you through", () => {
  it("names the broader follow for every left-out environment", () => {
    expect(
      stillReachesLines({
        choice: { environmentIds: ["prod"], includeUnscoped: true },
        environments,
        inherited,
      }),
    ).toEqual(["Staging still reaches you through: Everything"]);
  });

  it("says nothing for all environments or without the per-environment answer", () => {
    expect(
      stillReachesLines({ choice: { environmentIds: null, includeUnscoped: true }, environments, inherited }),
    ).toEqual([]);
    expect(
      stillReachesLines({
        choice: { environmentIds: ["prod"], includeUnscoped: true },
        environments,
        inherited: undefined,
      }),
    ).toEqual([]);
  });
});
