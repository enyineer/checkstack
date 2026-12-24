import React from "react";
import { Download } from "lucide-react";
import type { InstallState, SizeCapConfig } from "@checkstack/script-packages-common";
import {
  Button,
  FormError,
  SettingsSection,
  StatTile,
  StatusBadge,
  formatBytes,
  formatDateTime,
} from "@checkstack/ui";
import { installStatusKind, installStatusWord } from "../pages/status-display";

export interface InstalledSectionProps {
  state: InstallState;
  /** The size limit; `undefined` while it loads. */
  sizeLimit: SizeCapConfig | undefined;
  /** The caller may install. */
  canInstall: boolean;
  installing: boolean;
  onInstall: () => void;
}

/** Whether the allowed packages are installed, and how much space they take. */
export const InstalledSection: React.FC<InstalledSectionProps> = ({
  state,
  sizeLimit,
  canInstall,
  installing,
  onInstall,
}) => {
  const running = installing || state.status === "installing";
  const large = sizeLimit !== undefined && state.totalSizeBytes > sizeLimit.warnBytes;
  return (
    <SettingsSection
      id="install"
      title="Installed"
      description="Scripts can only import what is installed. Install again after you add, remove or switch a package."
      actions={
        canInstall ? (
          <Button type="button" onClick={onInstall} disabled={running}>
            <Download className="h-4 w-4" />
            {running ? "Installing..." : "Install now"}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        <StatusBadge
          status={installStatusKind(state.status)}
          label={installStatusWord(state.status)}
        />
        {state.totalSizeBytes > 0 && (
          <StatTile
            variant="plain"
            label="Size"
            value={formatBytes(state.totalSizeBytes)}
            tone={large ? "warning" : "neutral"}
            note={
              large
                ? `This is more than the ${formatBytes(sizeLimit.warnBytes)} you want to be warned about.`
                : state.lastInstalledAt
                  ? `Installed ${formatDateTime(state.lastInstalledAt)}`
                  : undefined
            }
          />
        )}
        {state.errorMessage && <FormError>{state.errorMessage}</FormError>}
      </div>
    </SettingsSection>
  );
};
