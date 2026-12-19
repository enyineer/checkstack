import React from "react";
import { Label, SettingsSection, Toggle } from "@checkstack/ui";

/** Whether a failed mirror may fall back to the original (upstream) URL. */
export function FallbackSection({
  allowed,
  saving,
  hasMirrors,
  onChange,
}: {
  allowed: boolean;
  saving: boolean;
  hasMirrors: boolean;
  onChange: (allowed: boolean) => void;
}): React.ReactElement {
  return (
    <SettingsSection
      id="fallback"
      title="Upstream fallback"
      description="Whether a download may fall back to the original URL when its mirror fails."
    >
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <Toggle
            id="allow-direct-fallback"
            checked={allowed}
            disabled={saving}
            onCheckedChange={onChange}
          />
          <Label htmlFor="allow-direct-fallback">
            Allow direct upstream fallback
          </Label>
        </div>
        <p className="text-sm text-muted-foreground">
          {allowed
            ? "When a mirror does not have a file or is down, the platform tries the original URL next (through the proxy)."
            : "The original URL is never contacted for a download that a mirror rule covers. A mirror outage fails the download. Downloads that no rule covers still go to their own host."}
        </p>
        {!hasMirrors && (
          <p className="text-sm text-muted-foreground">
            This only matters once you add a mirror rule.
          </p>
        )}
      </div>
    </SettingsSection>
  );
}
