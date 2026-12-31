import { pluginMetadata } from "@checkstack/updates-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { Text } from "@checkstack/common";

/** What an upgrade notice is told about the upgrade it reports on. */
export interface UpgradeNoticeContext {
  /**
   * When this instance first started the release it was upgraded to. Data made
   * after it was made with the new behavior, so it needs no notice. Absent:
   * not recorded.
   */
  upgradedAt?: Date;
}

/** One thing an upgrade changed that an administrator should know about. */
export interface UpgradeNotice {
  /** Local id, unique in the plugin (`guests-see-nothing`). Never reuse one. */
  id: string;
  /** The release that made the change (`1.0.0`). Shown to instances that come from an older one. */
  since: string;
  /**
   * `changed`: something behaves differently, nothing to do. `action`: the
   * instance needs a change that only a person can make, usually in another
   * system. The body then says exactly which.
   */
  kind: "changed" | "action";
  /** What is different, in one short sentence. */
  label: Text;
  /** What it means for this instance and, for an `action`, the exact fix. */
  body: Text;
  /** Where to look at it or change it. */
  link?: { label: Text; href: string };
  /**
   * Whether this instance is affected. Read each time the notice is shown, so
   * keep it one cheap query; an instance that is not affected never sees the
   * entry. Absent: every upgraded instance is affected. A throw hides the entry.
   */
  applies?: (context?: UpgradeNoticeContext) => Promise<boolean>;
}

export interface UpgradeNoticeExtensionPoint {
  register(notice: UpgradeNotice): void;
}

/**
 * Tell administrators what an upgrade changed. The updates plugin shows the
 * entries that apply once after the upgrade, and keeps them on Settings >
 * Platform > Updates. Data migrations need no entry: they are automatic.
 *
 * @example
 * env.getExtensionPoint(upgradeNoticeExtensionPoint).register({
 *   id: "guests-see-nothing",
 *   since: "1.0.0",
 *   kind: "changed",
 *   label: "Visitors who are not signed in see nothing by default",
 *   body: "Choose what visitors may see if you want that.",
 *   link: { label: "Visitors", href: "/settings/access/guests" },
 * });
 */
export const upgradeNoticeExtensionPoint = createExtensionPoint<UpgradeNoticeExtensionPoint>({
  plugin: pluginMetadata,
  id: "upgradeNotice",
  description:
    "Tell administrators once what an upgrade changed for their instance, with the exact fix when a person has to act.",
  since: "1.0.0",
  contributions: { register: { ids: "local" } },
});
