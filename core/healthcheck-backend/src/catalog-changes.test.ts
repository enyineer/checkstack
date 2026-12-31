import { describe, expect, it, mock } from "bun:test";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import {
  createEnvironmentDeletedListener,
  createSatelliteAssignmentsChangedListener,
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

  it("is idempotent: a repeated resourceDeleted delivery asks for the same reconcile", async () => {
    const d = deps();
    const listener = createEnvironmentDeletedListener(d);
    const event = { resourceType: catalogResourceTypes.environment, ids: ["prod"] };
    await listener(event);
    await listener(event);
    expect(d.reconcile.mock.calls).toEqual([[{}], [{}]]);
    expect(d.invalidateSystem).not.toHaveBeenCalled();
  });
});

describe("satellites hear of everything their assignments are made of", () => {
  it.each([
    healthCheckResourceTypes.configuration,
    catalogResourceTypes.system,
    catalogResourceTypes.environment,
  ])("a changed %s is pushed", async (resourceType) => {
    const notifyAssignmentsChanged = mock(async () => {});
    await createSatelliteAssignmentsChangedListener({ notifyAssignmentsChanged })({ resourceType });
    expect(notifyAssignmentsChanged).toHaveBeenCalledTimes(1);
  });

  it("anything else is not", async () => {
    const notifyAssignmentsChanged = mock(async () => {});
    await createSatelliteAssignmentsChangedListener({ notifyAssignmentsChanged })({
      resourceType: catalogResourceTypes.group,
    });
    expect(notifyAssignmentsChanged).not.toHaveBeenCalled();
  });
});
