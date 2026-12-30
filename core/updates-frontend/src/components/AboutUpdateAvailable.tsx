import React from "react";
import { CircleArrowUp } from "lucide-react";
import { SettingsSection, standaloneLinkClass } from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { UpdatesApi } from "@checkstack/updates-common";
import { describeUpdateStatus } from "../logic/status-text";

/**
 * The About page line: "Update available: <version>", linking to the release
 * notes. Shown only when a newer release is available and the caller can read
 * the update status (a gated read); otherwise it renders nothing.
 */
export function AboutUpdateAvailable(): React.ReactElement | null {
  const client = usePluginClient(UpdatesApi);
  const status = client.getStatus.useGatedQuery();
  if (status.state !== "ready") return null;
  const view = describeUpdateStatus({
    lastCheck: status.data.lastCheck,
    lastError: status.data.lastError,
    enabled: status.data.enabled,
  });
  if (view.kind !== "available") return null;

  return (
    <SettingsSection id="update-available">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <CircleArrowUp className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <span className="text-foreground">
          Update available: <strong>{view.version}</strong>
        </span>
        {view.url !== null && (
          <a
            href={view.url}
            target="_blank"
            rel="noopener noreferrer"
            className={standaloneLinkClass}
          >
            Release notes
          </a>
        )}
      </div>
    </SettingsSection>
  );
}
