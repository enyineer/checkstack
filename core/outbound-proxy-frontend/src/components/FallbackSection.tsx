import React from "react";
import { Label, SettingsSection, Toggle } from "@checkstack/ui";

/** Whether a download may go to its original address when its mirror fails. */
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
      title="When a mirror fails"
      description="What happens to a download when its mirror is down or does not have the file."
    >
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <Label htmlFor="allow-direct-fallback">
              Use the original address when a mirror fails
            </Label>
            <p className="text-sm text-muted-foreground">
              {allowed
                ? "Checkstack then tries the original address, through the proxy if one is set."
                : "The download then fails: the original address of a mirrored file is never contacted. Files without a mirror rule still come from their original address."}
            </p>
          </div>
          <Toggle
            id="allow-direct-fallback"
            checked={allowed}
            disabled={saving}
            onCheckedChange={onChange}
          />
        </div>
        {!hasMirrors && (
          <p className="text-sm text-muted-foreground">
            This only matters once you add a mirror rule.
          </p>
        )}
      </div>
    </SettingsSection>
  );
}
