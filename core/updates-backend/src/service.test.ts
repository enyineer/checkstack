import { createSettingsService } from "@checkstack/backend-api/host";
import { describe, expect, it } from "bun:test";
import { type ConfigService } from "@checkstack/backend-api";
import { updatesSettings } from "@checkstack/updates-common";
import { parseUpdatesEnv } from "./env";
import { createUpdatesService, type UpdateNotification } from "./service";
import { updatesStateSettings } from "./state-settings";

function fakeConfigService(store: Map<string, unknown>): ConfigService {
  return {
    async set<T>({ id, data }: { id: string; data: T }): Promise<void> {
      store.set(id, data);
    },
    async get<T>({ id }: { id: string }): Promise<T | undefined> {
      return store.has(id) ? (store.get(id) as T) : undefined;
    },
    async getRedacted<T>(): Promise<Partial<T> | undefined> {
      throw new Error("not used in these tests");
    },
    async getMany({ entries }: { entries: ReadonlyArray<{ id: string }> }) {
      return new Map(
        entries.flatMap(({ id }) => (store.has(id) ? [[id, store.get(id)] as const] : [])),
      ) as never;
    },
    async delete({ id }: { id: string }): Promise<void> {
      store.delete(id);
    },
    async list(): Promise<string[]> {
      return [...store.keys()];
    },
  };
}

const platformInfo = {
  releaseVersion: "1.0.0",
  listLoadedPlugins: async () => [],
};

function release(tag: string, prerelease = false) {
  return {
    tag_name: tag,
    name: tag,
    html_url: `https://github.com/enyineer/checkstack/releases/tag/${tag}`,
    prerelease,
    draft: false,
    published_at: "2026-01-01T00:00:00Z",
  };
}

function makeService({
  seed = {},
  env = {},
  secondary = false,
  releases = [release("v1.0.1")],
  adminUserIds = ["admin-1", "admin-2"],
  respond,
}: {
  respond?: (url: string) => { status: number; body: unknown };
  seed?: Record<string, unknown>;
  env?: Record<string, string>;
  secondary?: boolean;
  releases?: ReturnType<typeof release>[];
  adminUserIds?: string[];
} = {}) {
  const store = new Map<string, unknown>(Object.entries(seed));
  const notifications: UpdateNotification[] = [];
  const service = createUpdatesService({
    settings: createSettingsService({ config: fakeConfigService(store) }),
    env: parseUpdatesEnv({ env }),
    platformInfo,
    isSecondaryInstance: secondary,
    createFetch: () => async (url) => {
      const { status, body } = respond?.(url) ?? { status: 200, body: releases };
      return { ok: status < 400, status, json: async () => body };
    },
    listAdminUserIds: async () => adminUserIds,
    sendNotification: async (notification) => {
      notifications.push(notification);
    },
  });
  return { service, store, notifications };
}

describe("createUpdatesService.checkNow", () => {
  it("reports an available update and notifies the rule holders once", async () => {
    const { service, notifications } = makeService();
    const outcome = await service.checkNow();
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.updateAvailable).toBe(true);
      expect(outcome.result.latestVersion).toBe("v1.0.1");
    }
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toEqual({
      version: "v1.0.1",
      runningVersion: "1.0.0",
      url: "https://github.com/enyineer/checkstack/releases/tag/v1.0.1",
      adminUserIds: ["admin-1", "admin-2"],
    });
  });

  it("never notifies the same version twice", async () => {
    const { service, notifications } = makeService();
    await service.checkNow();
    await service.checkNow();
    await service.checkNow();
    expect(notifications).toHaveLength(1);
  });

  it("does not notify when notifyAdmins is false", async () => {
    const { service, notifications } = makeService({
      seed: { [updatesSettings.id]: { notifyAdmins: false } },
    });
    await service.checkNow();
    expect(notifications).toHaveLength(0);
  });

  it("does not notify when no update is available", async () => {
    const { service, notifications } = makeService({
      releases: [release("v1.0.0")],
    });
    const outcome = await service.checkNow();
    expect(outcome.ok).toBe(true);
    expect(notifications).toHaveLength(0);
  });

  it("refuses when the environment forces the check off", async () => {
    const { service, notifications } = makeService({
      env: { CHECKSTACK_UPDATE_CHECK: "off" },
    });
    const outcome = await service.checkNow();
    expect(outcome).toEqual({ ok: false, reason: "forced-off" });
    expect(notifications).toHaveLength(0);
  });
});

describe("createUpdatesService.getStatus", () => {
  it("returns the running version, line and last result", async () => {
    const { service } = makeService();
    const before = await service.getStatus();
    expect(before.runningVersion).toBe("1.0.0");
    expect(before.releaseLine).toBe("stable");
    expect(before.enabled).toBe(true);
    expect(before.source).toBe("admin");
    expect(before.lastCheck).toBeNull();

    await service.checkNow();
    const after = await service.getStatus();
    expect(after.lastCheck?.latestVersion).toBe("v1.0.1");
  });

  it("reports the environment as the source when forced off", async () => {
    const { service } = makeService({
      env: { CHECKSTACK_UPDATE_CHECK: "off" },
    });
    const status = await service.getStatus();
    expect(status.enabled).toBe(false);
    expect(status.source).toBe("environment");
  });
});

describe("createUpdatesService.runDailyCheck", () => {
  it("checks when enabled", async () => {
    const { service, notifications } = makeService();
    expect(await service.runDailyCheck()).toBe("checked");
    expect(notifications).toHaveLength(1);
  });

  it("skips on a secondary instance", async () => {
    const { service, notifications } = makeService({ secondary: true });
    expect(await service.runDailyCheck()).toBe("skipped-secondary");
    expect(notifications).toHaveLength(0);
  });

  it("skips when forced off", async () => {
    const { service } = makeService({ env: { CHECKSTACK_UPDATE_CHECK: "off" } });
    expect(await service.runDailyCheck()).toBe("skipped-forced-off");
  });

  it("skips when the admin turned it off", async () => {
    const { service, notifications } = makeService({
      seed: { [updatesSettings.id]: { enabled: false } },
    });
    expect(await service.runDailyCheck()).toBe("skipped-disabled");
    expect(notifications).toHaveLength(0);
  });

  it("stores the last result in the state store", async () => {
    const { service, store } = makeService();
    await service.runDailyCheck();
    const state = store.get(updatesStateSettings.id) as {
      lastCheck: { latestVersion: string } | null;
      lastNotifiedVersion: string | null;
    };
    expect(state.lastCheck?.latestVersion).toBe("v1.0.1");
    expect(state.lastNotifiedVersion).toBe("v1.0.1");
  });
});

describe("createUpdatesService after a failed or outdated check", () => {
  const found = {
    checkedAt: "2026-01-01T00:00:00.000Z",
    outcome: "ok",
    latestVersion: "v1.0.1",
    updateAvailable: true,
    url: "https://example.test/v1.0.1",
    reason: null,
  };

  it("throws for a transient failure and keeps the last good result", async () => {
    const { service } = makeService({
      seed: { [updatesStateSettings.id]: { lastCheck: found, lastNotifiedVersion: "v1.0.1" } },
      respond: () => ({ status: 403, body: {} }),
    });
    expect(service.runDailyCheck()).rejects.toThrow("http-403");
    await Bun.sleep(0);
    const status = await service.getStatus();
    expect(status.lastCheck?.latestVersion).toBe("v1.0.1");
    expect(status.lastError?.reason).toBe("http-403");
  });

  it("does not throw for a failure a retry cannot fix", async () => {
    const { service } = makeService({ respond: () => ({ status: 404, body: {} }) });
    expect(await service.runDailyCheck()).toBe("checked");
  });

  it("stops reporting an update once the instance runs it", async () => {
    const { service } = makeService({
      seed: {
        [updatesStateSettings.id]: {
          lastCheck: { ...found, latestVersion: "v1.0.0" },
          lastNotifiedVersion: null,
        },
      },
    });
    const status = await service.getStatus();
    expect(status.lastCheck?.updateAvailable).toBe(false);
  });

  it("finds a stable release behind a full page of release candidates", async () => {
    const candidates = Array.from({ length: 100 }, (_, i) =>
      release(`v1.1.0-rc.${i + 1}`, true),
    );
    const { service } = makeService({
      respond: (url) => ({
        status: 200,
        body: new URL(url).searchParams.get("page") === "2" ? [release("v1.0.1")] : candidates,
      }),
    });
    const outcome = await service.checkNow();
    expect(outcome.ok && outcome.result.latestVersion).toBe("v1.0.1");
  });

  it("says unknown when the line has no release", async () => {
    const { service } = makeService({ releases: [release("v1.1.0-rc.1", true)] });
    const outcome = await service.checkNow();
    expect(outcome.ok && outcome.result.reason).toBe("no-release-found");
  });
});
