import React from "react";
import { Link } from "react-router";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { Badge, SettingsSection, Subheading, formatDateTime } from "@checkstack/ui";
import { UpdatesApi } from "@checkstack/updates-common";

/** What the last upgrade changed for this instance. Absent when it was never upgraded. */
export function LastUpgradeSection(): React.ReactElement | null {
  const client = usePluginClient(UpdatesApi);
  const summary = readyData(client.getUpgradeSummary.useGatedQuery());
  if (!summary?.upgrade) return null;
  const { upgrade, entries } = summary;
  return (
    <SettingsSection
      id="last-upgrade"
      title="What changed"
      description={
        `Upgraded ${upgrade.from === null ? "" : `from ${upgrade.from} `}to ${upgrade.to}` +
        `${upgrade.upgradedAt === null ? "" : ` on ${formatDateTime(upgrade.upgradedAt)}`}. ` +
        "Data and settings were moved over automatically."
      }
    >
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing works differently on this instance.</p>
      ) : (
        <ul className="divide-y divide-border">
          {entries.map((entry) => (
            <li key={entry.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <Subheading>{entry.title}</Subheading>
                {entry.kind === "action" && <Badge variant="secondary">Needs a change</Badge>}
              </div>
              <p className="text-sm text-muted-foreground">
                {entry.body}{" "}
                {entry.link && (
                  <Link to={entry.link.href} className="text-link hover:underline">
                    {entry.link.label}
                  </Link>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}
