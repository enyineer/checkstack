import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { testPluginMetadata } from "@checkstack/common";
import type { UpgradeNotice } from "@checkstack/updates-backend-api";
import {
  createUpgradeNoticeRegistry,
  createUpgradeNotices,
  isPartOfUpgrade,
  nextUpgradeHistory,
  type InstanceOrigin,
  type UpgradeHistory,
} from "./upgrade-notices";

const now = new Date("2026-12-22T10:00:00.000Z");
const at = now.toISOString();

describe("nextUpgradeHistory", () => {
  const next = (args: { history: UpgradeHistory | null; running: string; origin?: InstanceOrigin }) =>
    nextUpgradeHistory({ origin: "new", now, ...args });

  it("tells a new installation from one that kept no history", () => {
    expect(next({ history: null, running: "1.0.0" })).toEqual({ current: "1.0.0" });
    expect(next({ history: null, running: "1.0.0", origin: "before-1.0" })).toEqual({
      current: "1.0.0",
      previous: null,
      upgradedAt: at,
    });
    expect(next({ history: null, running: "1.0.0", origin: "candidate" })).toEqual({
      current: "1.0.0",
      previous: "1.0.0-rc",
      upgradedAt: at,
    });
  });

  it("moves forward on a newer release only", () => {
    const history = { current: "1.0.0" };
    expect(next({ history, running: "1.1.0" })).toEqual({
      current: "1.1.0",
      previous: "1.0.0",
      upgradedAt: at,
    });
    // A restart, and an old pod of a rolling deploy, change nothing.
    expect(next({ history, running: "1.0.0" })).toBe(history);
    expect(next({ history: { current: "1.1.0" }, running: "1.0.0" })).toEqual({ current: "1.1.0" });
  });
});

describe("isPartOfUpgrade", () => {
  const part = (previous: string | null | undefined, current: string, kind: UpgradeNotice["kind"] = "changed") =>
    isPartOfUpgrade({ since: "1.0.0", kind, history: { current, previous } });

  it("covers an upgrade that crosses the release", () => {
    expect(part("0.149.0", "1.0.0")).toBe(true);
    expect(part("0.149.0", "1.0.0-rc.19")).toBe(true);
    expect(part(null, "1.0.0")).toBe(true);
  });

  it("tells an instance installed on a candidate only what needs an action", () => {
    expect(part("1.0.0-rc", "1.0.0")).toBe(false);
    expect(part("1.0.0-rc", "1.0.0", "action")).toBe(true);
  });

  it("does not repeat an entry a candidate already showed, nor show it to a new install", () => {
    expect(part("1.0.0-rc.19", "1.0.0")).toBe(false);
    expect(part("1.0.0", "1.1.0")).toBe(false);
    expect(part(undefined, "1.0.0")).toBe(false);
  });
});

describe("the upgrade summary", () => {
  const notice = (id: string, extra: Partial<UpgradeNotice> = {}) => ({
    id,
    qualifiedId: `demo.${id}`,
    since: "1.0.0",
    kind: "changed" as const,
    label: id,
    body: "b",
    ...extra,
  });
  function harness({ admins, ranBefore1 = true }: { admins: boolean; ranBefore1?: boolean }) {
    let stored: unknown;
    return createUpgradeNotices({
      settings: {
        get: async (definition) => (stored ?? definition.default) as never,
        set: async ({ value }) => {
          stored = value;
          return value as never;
        },
      },
      releaseVersion: "1.0.0",
      hasAdministrators: async () => admins,
      ranBefore1: async () => ranBefore1,
      logger: { debug: () => {} },
      now: () => now,
    });
  }

  it("does not claim that 0.x behavior changed on an instance that never ran 0.x", async () => {
    const upgrades = harness({ admins: true, ranBefore1: false });
    await upgrades.recordStart();
    const summary = await upgrades.getSummary({
      notices: [notice("changed"), notice("act", { kind: "action" })],
    });
    expect(summary.entries.map(({ id }) => id)).toEqual(["demo.act"]);
  });

  it("lists the entries that apply, actions first; one that fails is left out", async () => {
    const upgrades = harness({ admins: true });
    await upgrades.recordStart();
    const summary = await upgrades.getSummary({
      notices: [
        notice("always"),
        notice("never", { applies: async () => false }),
        notice("broken", { applies: () => Promise.reject(new Error("db")) }),
        notice("todo", { kind: "action", applies: async () => true }),
      ],
    });
    expect(summary.upgrade).toEqual({ from: null, to: "1.0.0", upgradedAt: at });
    expect(summary.entries.map((entry) => entry.id)).toEqual(["demo.todo", "demo.always"]);
  });

  it("tells an entry when this instance was upgraded, so it can leave newer data alone", async () => {
    const upgrades = harness({ admins: true });
    await upgrades.recordStart();
    const seen: Array<Date | undefined> = [];
    await upgrades.getSummary({
      notices: [
        notice("dated", {
          applies: async (context) => {
            seen.push(context?.upgradedAt);
            return true;
          },
        }),
      ],
    });
    expect(seen).toEqual([new Date(at)]);
  });

  it("says nothing on a new installation", async () => {
    const upgrades = harness({ admins: false });
    await upgrades.recordStart();
    expect(await upgrades.getSummary({ notices: [notice("always")] })).toEqual({
      upgrade: null,
      entries: [],
    });
  });
});

describe("createUpgradeNoticeRegistry", () => {
  it("drops the entries of an uninstalled plugin, leaving others", () => {
    const registry = createUpgradeNoticeRegistry();
    const notice: UpgradeNotice = { id: "moved", since: "1.0.0", kind: "changed", label: "t", body: "b" };
    registry.forOwner({ plugin: testPluginMetadata({ pluginId: "gone-notices" }) }).register(notice);
    registry.forOwner({ plugin: testPluginMetadata({ pluginId: "kept-notices" }) }).register(notice);
    unregisterAllRegistriesByOwner({ pluginId: "gone-notices" });
    expect(registry.list()).toHaveLength(1);
  });
});
