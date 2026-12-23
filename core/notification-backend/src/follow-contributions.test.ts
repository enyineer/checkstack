import { describe, it, expect } from "bun:test";
import {
  createAlertTypeFactory,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import {
  unregisterAllRegistriesByOwner,
  type Logger,
} from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";
import { createFollowContributions } from "./follow-contributions";

const meta = (pluginId: string) => ({ pluginId }) as PluginMetadata;

function makeTarget(pluginId: string) {
  return defineNotificationTarget({
    pluginMetadata: meta(pluginId),
    localId: "thing",
    resourceKind: "thing",
    keyOf: (r: { id: string }) => r.id,
    labelOf: (r: { id: string }) => r.id,
  });
}

function makeAlertType({
  pluginId,
  target,
}: {
  pluginId: string;
  target: ReturnType<typeof makeTarget>;
}) {
  const { defineAlertType } = createAlertTypeFactory(meta(pluginId));
  return defineAlertType({
    localId: "changed",
    display: { title: "Changed", description: "Changed" },
    about: [target],
  });
}

const logger = {
  error: () => {},
  warn: () => {},
  info: () => {},
  debug: () => {},
} as unknown as Logger;

describe("createFollowContributions", () => {
  it("writes a target before its alert type for a plugin installed later", async () => {
    const follows = createFollowContributions();
    const written: string[] = [];
    const targets = new Set<string>();
    await follows.flush({
      logger,
      persist: {
        target: async ({ targetTypeId }) => {
          await Bun.sleep(5);
          targets.add(targetTypeId);
          written.push(targetTypeId);
        },
        alertType: async ({ alertTypeId }) => {
          // The database refuses an alert type whose target has no row yet.
          if (!targets.has("late.thing")) throw new Error("not registered");
          written.push(alertTypeId);
        },
      },
    });

    const handle = follows.extensionPoint({ plugin: meta("late") });
    const target = makeTarget("late");
    handle.registerTarget(target);
    handle.registerAlertType(makeAlertType({ pluginId: "late", target }));
    await Bun.sleep(30);
    expect(written).toEqual(["late.thing", "late.changed"]);
  });

  it("throws on a duplicate target and alert type, naming the id", () => {
    const follows = createFollowContributions();
    const handle = follows.extensionPoint({ plugin: meta("dupe-owner") });
    const target = makeTarget("dupe-owner");
    handle.registerTarget(target);
    expect(() => handle.registerTarget(target)).toThrow("dupe-owner.thing");
    const alert = makeAlertType({ pluginId: "dupe-owner", target });
    handle.registerAlertType(alert);
    expect(() => handle.registerAlertType(alert)).toThrow("dupe-owner.changed");
  });

  it("drops an uninstalled plugin's unpersisted contributions, keeps the others", async () => {
    const follows = createFollowContributions();
    for (const pluginId of ["gone-owner", "kept-owner"]) {
      const handle = follows.extensionPoint({ plugin: meta(pluginId) });
      const target = makeTarget(pluginId);
      handle.registerTarget(target);
      handle.registerAlertType(makeAlertType({ pluginId, target }));
    }
    unregisterAllRegistriesByOwner({ pluginId: "gone-owner" });

    const persisted: string[] = [];
    await follows.flush({
      logger,
      persist: {
        target: async (record) => void persisted.push(record.targetTypeId),
        alertType: async (record) => void persisted.push(record.alertTypeId),
      },
    });
    expect(persisted.toSorted()).toEqual([
      "kept-owner.changed",
      "kept-owner.thing",
    ]);
  });

  it("keeps what could not be saved, so the next attempt saves it", async () => {
    const follows = createFollowContributions();
    const target = makeTarget("late-owner");
    follows.extensionPoint({ plugin: meta("late-owner") }).registerTarget(target);
    const persisted: string[] = [];
    let down = true;
    const attempt = () =>
      follows.flush({
        logger,
        persist: {
          target: async (record) => {
            if (down) throw new Error("connection timeout");
            persisted.push(record.targetTypeId);
          },
          alertType: async () => {},
        },
      });
    await expect(attempt()).rejects.toThrow("1 follow target(s) and alert type(s) are left");
    down = false;
    await attempt();
    expect(persisted).toEqual([target.targetTypeId]);
  });
});
