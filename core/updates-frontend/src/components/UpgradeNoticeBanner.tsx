import React from "react";
import { Link } from "react-router";
import { Sparkles, TriangleAlert, X } from "lucide-react";
import { resolveRoute } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { useTipState } from "@checkstack/tips-frontend";
import { IconButton } from "@checkstack/ui";
import {
  pluginMetadata,
  UpdatesApi,
  updatesRoutes,
  type UpgradeSummary,
} from "@checkstack/updates-common";
import { upgradeBannerText, upgradeNoticeId, upgradeTitle } from "../logic/upgrade-summary";

/**
 * Shown to administrators once after an upgrade that changed something for this
 * instance: one line that leads to the list on Settings > Platform > Updates.
 * Dismissing it is remembered per person. No animation, so nothing to reduce on
 * low-power devices.
 */
export function UpgradeNoticeBanner(): React.ReactElement | null {
  const client = usePluginClient(UpdatesApi);
  const summary = readyData(
    client.getUpgradeSummary.useGatedQuery(undefined, { staleTime: 5 * 60_000 }),
  );
  if (!summary?.upgrade || summary.entries.length === 0) return null;
  return <UpgradeNoticeStrip upgrade={summary.upgrade} entries={summary.entries} />;
}

function UpgradeNoticeStrip({
  upgrade,
  entries,
}: {
  upgrade: NonNullable<UpgradeSummary["upgrade"]>;
  entries: UpgradeSummary["entries"];
}): React.ReactElement | null {
  const tip = useTipState({ plugin: pluginMetadata, id: upgradeNoticeId({ upgrade, entries }) });
  if (tip.isLoading || tip.isDismissed) return null;
  const needsAction = entries.some((entry) => entry.kind === "action");
  const Icon = needsAction ? TriangleAlert : Sparkles;
  return (
    <div className="border-b border-border bg-card px-4 py-2" role="status">
      <div className="mx-auto flex max-w-7xl items-center gap-3">
        <Icon
          aria-hidden
          className={needsAction ? "h-4 w-4 shrink-0 text-warning" : "h-4 w-4 shrink-0 text-muted-foreground"}
        />
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{upgradeTitle({ upgrade })}.</span>{" "}
          {upgradeBannerText({ entries })}{" "}
          <Link
            to={`${resolveRoute(updatesRoutes.routes.settings)}#last-upgrade`}
            className="text-link hover:underline"
          >
            See what changed
          </Link>
        </p>
        <IconButton size="sm" onClick={tip.dismiss} label="Dismiss the upgrade notice" icon={<X />} />
      </div>
    </div>
  );
}
