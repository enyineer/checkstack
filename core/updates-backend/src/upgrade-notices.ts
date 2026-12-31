import { createOwnedRegistry } from "@checkstack/backend-api";
import {
  defineSettings,
  extractErrorMessage,
  resolveText,
  type PluginMetadata,
} from "@checkstack/common";
import type { SettingsService } from "@checkstack/backend-api";
import type { UpgradeNotice } from "@checkstack/updates-backend-api";
import { compareVersions, type UpgradeSummary } from "@checkstack/updates-common";
import { z } from "zod";

/**
 * "What changed in this upgrade".
 *
 * The instance remembers which release it ran last. When a newer one starts, the
 * entries plugins contributed for the releases in between apply to it. Where the
 * state lives: one settings row in Postgres, so every pod answers alike. Who
 * dismissed the notice is kept per person by the tips plugin.
 */

export const UpgradeHistorySchema = z.object({
  /** The newest release that has started on this database. */
  current: z.string(),
  /**
   * What it was upgraded from. null: a release before 1.0, which kept no
   * history. Absent: a new installation.
   */
  previous: z.string().nullable().optional(),
  upgradedAt: z.string().datetime().optional(),
});
export type UpgradeHistory = z.infer<typeof UpgradeHistorySchema>;

export const upgradeHistorySettings = defineSettings({
  id: "updates.upgrade-history",
  version: 1,
  schema: z.object({ history: UpgradeHistorySchema.nullable() }),
  default: { history: null },
});

/** Stands for "a 1.0 candidate"; which one was not recorded. */
const UNRECORDED_CANDIDATE = "1.0.0-rc";

/** What ran on this database before the first release that keeps a history. */
export type InstanceOrigin = "new" | "candidate" | "before-1.0";

/**
 * The history after `running` has started. Unchanged on a plain restart and when
 * an OLDER release starts (a pod of a rolling deploy, a rollback).
 */
export function nextUpgradeHistory({
  history,
  running,
  origin,
  now,
}: {
  history: UpgradeHistory | null;
  running: string;
  /** Used while there is no history. */
  origin: InstanceOrigin;
  now: Date;
}): UpgradeHistory {
  if (history === null) {
    if (origin === "new") return { current: running };
    return {
      current: running,
      previous: origin === "candidate" ? UNRECORDED_CANDIDATE : null,
      upgradedAt: now.toISOString(),
    };
  }
  return compareVersions(running, history.current) === 1
    ? { current: running, previous: history.current, upgradedAt: now.toISOString() }
    : history;
}

/** Whether an entry belongs to the upgrade `history` describes. */
export function isPartOfUpgrade({
  since,
  kind,
  history,
}: {
  since: string;
  kind: UpgradeNotice["kind"];
  history: UpgradeHistory;
}): boolean {
  if (history.previous === undefined) return false;
  // Nothing changed for an instance installed on a candidate, but nobody was
  // told yet what needs an action either.
  if (history.previous === UNRECORDED_CANDIDATE && kind === "action") return true;
  // A candidate of a release already behaves like it: 1.0.0-rc.19 includes 1.0.0.
  const includedIn = (version: string): boolean =>
    compareVersions(since, version.split("-", 1)[0] ?? version) !== 1;
  return includedIn(history.current) && (history.previous === null || !includedIn(history.previous));
}

export function createUpgradeNotices({
  settings,
  releaseVersion,
  hasAdministrators,
  ranBefore1,
  logger,
  now = () => new Date(),
}: {
  settings: Pick<SettingsService, "get" | "set">;
  releaseVersion: string;
  hasAdministrators: () => Promise<boolean>;
  /** Whether anybody used this instance before 1.0 and its candidates. */
  ranBefore1: () => Promise<boolean>;
  logger: { debug: (message: string) => void };
  now?: () => Date;
}) {
  const findOrigin = async (): Promise<InstanceOrigin> => {
    if (!(await hasAdministrators())) return "new";
    return (await ranBefore1()) ? "before-1.0" : "candidate";
  };
  return {
    /** Record the running release. Idempotent, so every pod may do it on start. */
    async recordStart(): Promise<void> {
      const { history } = await settings.get(upgradeHistorySettings);
      const next = nextUpgradeHistory({
        history,
        running: releaseVersion,
        origin: history === null ? await findOrigin() : "new",
        now: now(),
      });
      if (history === null || next !== history) {
        await settings.set({ def: upgradeHistorySettings, value: { history: next } });
      }
    },

    async getSummary({
      notices,
    }: {
      notices: ReadonlyArray<UpgradeNotice & { qualifiedId: string }>;
    }): Promise<UpgradeSummary> {
      const { history } = await settings.get(upgradeHistorySettings);
      if (history?.previous === undefined) return { upgrade: null, entries: [] };
      const relevant = notices.filter(({ since, kind }) => isPartOfUpgrade({ since, kind, history }));
      const upgradedAt = history.upgradedAt ? new Date(history.upgradedAt) : undefined;
      const applying = await Promise.all(
        relevant.map(async ({ applies, qualifiedId }) => {
          try {
            return applies === undefined || (await applies({ upgradedAt }));
          } catch (error) {
            logger.debug(`Upgrade notice ${qualifiedId} skipped: ${extractErrorMessage(error)}`);
            return false;
          }
        }),
      );
      return {
        upgrade: {
          from: history.previous,
          to: history.current,
          upgradedAt: history.upgradedAt ?? null,
        },
        entries: relevant
          .filter((_notice, index) => applying[index])
          .toSorted((a, b) => Number(b.kind === "action") - Number(a.kind === "action"))
          .map((notice) => ({
            id: notice.qualifiedId,
            kind: notice.kind,
            title: resolveText(notice.label),
            body: resolveText(notice.body),
            link: notice.link
              ? { label: resolveText(notice.link.label), href: notice.link.href }
              : null,
          })),
      };
    },
  };
}

/** The contributed entries, owned by their plugins (removed on uninstall). */
export function createUpgradeNoticeRegistry() {
  const registry = createOwnedRegistry<UpgradeNotice>({
    name: "updates.upgradeNotice",
    idMode: "prefix",
    idOf: (notice) => notice.id,
  });
  return {
    forOwner: ({ plugin }: { plugin: PluginMetadata }) => ({
      register: (notice: UpgradeNotice): void => {
        registry.register({ owner: plugin, definition: notice });
      },
    }),
    list: (): Array<UpgradeNotice & { qualifiedId: string }> =>
      registry.entries().map(({ id, definition }) => ({ ...definition, qualifiedId: id })),
  };
}
