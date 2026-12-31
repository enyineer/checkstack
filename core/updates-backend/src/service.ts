import type { PlatformInfo, SettingsService } from "@checkstack/backend-api";
import {
  isNewer,
  updatesSettings,
  type UpdateCheckResult,
  type UpdatesStatus,
} from "@checkstack/updates-common";
import {
  isTransientReason,
  performCheck,
  type JsonFetch,
} from "./check";
import type { UpdatesEnv } from "./env";
import { updatesStateSettings } from "./state-settings";

/** What a notification dispatch needs. */
export interface UpdateNotification {
  /** The release tag, e.g. `v1.0.1`. */
  version: string;
  /** The version this instance is running. */
  runningVersion: string;
  /** The release notes URL. */
  url: string;
  /** The platform admins (holders of the manage rule) to notify. */
  adminUserIds: readonly string[];
}

/** The result of a manual check. */
export type CheckNowOutcome =
  | { ok: true; result: UpdateCheckResult }
  | { ok: false; reason: "forced-off" };

/** The result of the daily job. */
export type DailyCheckOutcome =
  | "skipped-secondary"
  | "skipped-forced-off"
  | "skipped-disabled"
  | "checked";

export interface UpdatesService {
  /** The update check status for the UI (running version, line, last result). */
  getStatus(): Promise<UpdatesStatus>;
  /** Run the check now. Fails when the environment forces it off. */
  checkNow(): Promise<CheckNowOutcome>;
  /**
   * The daily job: run the check unless skipped. Throws on a failure that a
   * retry can fix, so the queue tries again.
   */
  runDailyCheck(): Promise<DailyCheckOutcome>;
}

/**
 * The update check service. Reads the settings, runs the check through an
 * external (proxy-aware) fetch, stores the result and, when a new version is
 * available and admin notifications are on, sends ONE notification per
 * version.
 */
export function createUpdatesService({
  settings,
  env,
  platformInfo,
  isSecondaryInstance,
  createFetch,
  listAdminUserIds,
  sendNotification,
  now = () => new Date(),
}: {
  settings: Pick<SettingsService, "get" | "set">;
  env: UpdatesEnv;
  platformInfo: PlatformInfo;
  isSecondaryInstance: boolean;
  /**
   * The fetch for the releases call: the platform's outbound network service
   * (proxy, trusted certificates, mirror rules), read per call.
   */
  createFetch: () => JsonFetch;
  listAdminUserIds: () => Promise<readonly string[]>;
  sendNotification: (notification: UpdateNotification) => Promise<void>;
  now?: () => Date;
}): UpdatesService {
  const runningVersion = () => platformInfo.releaseVersion;

  async function runCheck(): Promise<UpdateCheckResult> {
    const value = await settings.get(updatesSettings);
    const fetch = createFetch();
    const result = await performCheck({
      fetch,
      url: env.releasesUrl,
      releaseLine: value.releaseLine,
      runningVersion: runningVersion(),
      now,
    });

    const state = await settings.get(updatesStateSettings);
    // A failed check never replaces what the last successful one found.
    const next =
      result.outcome === "ok"
        ? { ...state, lastCheck: result, lastError: null }
        : { ...state, lastError: result };
    await settings.set({ def: updatesStateSettings, value: next });

    if (
      result.outcome === "ok" &&
      result.updateAvailable &&
      result.latestVersion !== null &&
      result.url !== null &&
      value.notifyAdmins &&
      !env.forceOff &&
      state.lastNotifiedVersion !== result.latestVersion
    ) {
      const adminUserIds = await listAdminUserIds();
      await sendNotification({
        version: result.latestVersion,
        runningVersion: runningVersion(),
        url: result.url,
        adminUserIds,
      });
      await settings.set({
        def: updatesStateSettings,
        value: {
          ...next,
          lastNotifiedVersion: result.latestVersion,
        },
      });
    }

    return result;
  }

  return {
    async getStatus() {
      const value = await settings.get(updatesSettings);
      const state = await settings.get(updatesStateSettings);
      const running = runningVersion();
      const stored = state.lastCheck;
      // Judged now, not when the check ran: the instance may have been upgraded
      // since. A failed result stored by a 1.0 candidate counts as the error.
      const lastCheck =
        stored === null || stored.outcome === "error"
          ? null
          : {
              ...stored,
              updateAvailable:
                stored.latestVersion !== null &&
                isNewer({ candidate: stored.latestVersion, running }),
            };
      return {
        runningVersion: running,
        releaseLine: value.releaseLine,
        enabled: !env.forceOff && value.enabled,
        source: env.forceOff ? "environment" : "admin",
        lastCheck,
        lastError:
          state.lastError ?? (stored?.outcome === "error" ? stored : null),
      };
    },

    async checkNow() {
      if (env.forceOff) return { ok: false, reason: "forced-off" };
      return { ok: true, result: await runCheck() };
    },

    async runDailyCheck() {
      if (isSecondaryInstance) return "skipped-secondary";
      if (env.forceOff) return "skipped-forced-off";
      const value = await settings.get(updatesSettings);
      if (!value.enabled) return "skipped-disabled";
      const result = await runCheck();
      if (
        result.outcome === "error" &&
        isTransientReason({ reason: result.reason })
      ) {
        throw new Error(`The update check failed (${result.reason})`);
      }
      return "checked";
    },
  };
}
