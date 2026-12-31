import type { UpgradeSummary } from "@checkstack/updates-common";
import { countLabel } from "@checkstack/common";

type Upgraded = NonNullable<UpgradeSummary["upgrade"]>;

/** "Checkstack was upgraded to 1.0.0". */
export function upgradeTitle({ upgrade }: { upgrade: Upgraded }): string {
  return `Checkstack was upgraded to ${upgrade.to}`;
}

/** The one-line banner text after the title: what needs a person comes first. */
export function upgradeBannerText({ entries }: Pick<UpgradeSummary, "entries">): string {
  const actions = entries.filter((entry) => entry.kind === "action").length;
  const changes = entries.length - actions;
  const parts = [
    ...(actions > 0
      ? [`${countLabel({ count: actions, singular: "thing" })} ${actions === 1 ? "needs" : "need"} your attention`]
      : []),
    ...(changes > 0
      ? [`${countLabel({ count: changes, singular: "thing" })} ${changes === 1 ? "works" : "work"} differently`]
      : []),
  ];
  return `Your data was moved over automatically. ${parts.join(", ")}.`;
}

/**
 * The id the dismissal is stored under, per person. It names the upgrade and the
 * entries that need a person, so an `action` discovered later (the first sign-in
 * with an unusable identity) brings the notice back.
 */
export function upgradeNoticeId({
  upgrade,
  entries,
}: {
  upgrade: Upgraded;
  entries: UpgradeSummary["entries"];
}): string {
  const actions = entries
    .filter((entry) => entry.kind === "action")
    .map((entry) => entry.id)
    .toSorted()
    .join("-");
  return `whats-new-${upgrade.to}${actions === "" ? "" : `-${actions}`}`
    .replaceAll(/[^a-zA-Z0-9._-]/g, "-")
    .slice(0, 150)
    .replace(/\.$/, "");
}
