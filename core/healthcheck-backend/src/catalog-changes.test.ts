import { describe, expect, it, mock } from "bun:test";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  createEnvironmentDeletedListener,
  createSystemEnvironmentsChangedListener,
} from "./catalog-changes";

function deps() {
  return {
    reconcile: mock(async (_args: { systemIds?: readonly string[] }) => {}),
    invalidateSystem: mock(async (_systemId: string) => {}),
  };
}

describe("a system's environments changed", () => {
  it("reconciles exactly those systems and drops their cached status", async () => {
    const d = deps();
    await createSystemEnvironmentsChangedListener(d)({
      resourceType: catalogResourceTypes.system,
      ids: ["s1", "s2"],
      changedFields: ["environments"],
    });
    expect(d.reconcile.mock.calls).toEqual([[{ systemIds: ["s1", "s2"] }]]);
    expect(d.invalidateSystem).toHaveBeenCalledTimes(2);
  });

  it("reconciles when the event does not say what changed", async () => {
    const d = deps();
    await createSystemEnvironmentsChangedListener(d)({
      resourceType: catalogResourceTypes.system,
      ids: ["s1"],
    });
    expect(d.reconcile).toHaveBeenCalledTimes(1);
  });

  it("ignores other changes and other resources", async () => {
    const d = deps();
    const listener = createSystemEnvironmentsChangedListener(d);
    await listener({ resourceType: catalogResourceTypes.system, ids: ["s1"], changedFields: ["name"] });
    await listener({ resourceType: "other.thing", ids: ["s1"] });
    expect(d.reconcile).not.toHaveBeenCalled();
  });

  it("lets a failed reconcile through, so the delivery is retried", async () => {
    const listener = createSystemEnvironmentsChangedListener({
      ...deps(),
      reconcile: async () => {
        throw new Error("catalog down");
      },
    });
    await expect(
      listener({ resourceType: catalogResourceTypes.system, ids: ["s1"] }),
    ).rejects.toThrow("catalog down");
  });
});

describe("an environment was deleted", () => {
  it("reconciles everything, and only for environments", async () => {
    const d = deps();
    const listener = createEnvironmentDeletedListener(d);
    await listener({ resourceType: catalogResourceTypes.system, ids: ["s1"] });
    expect(d.reconcile).not.toHaveBeenCalled();
    await listener({ resourceType: catalogResourceTypes.environment, ids: ["prod"] });
    expect(d.reconcile.mock.calls).toEqual([[{}]]);
  });
});
