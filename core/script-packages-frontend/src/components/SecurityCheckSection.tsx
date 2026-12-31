import React from "react";
import { RefreshCw } from "lucide-react";
import type { AuditAdvisory, AuditState } from "@checkstack/script-packages-common";
import {
  Button,
  FormError,
  SettingsSection,
  Spinner,
  StatusBadge,
  formatDateTime,
} from "@checkstack/ui";
import { auditPostureKind, securityCheckWord } from "../pages/status-display";
import { AuditAdvisoriesTable } from "./AuditAdvisoriesTable";

export interface SecurityCheckSectionProps {
  state: AuditState;
  advisories: readonly AuditAdvisory[];
  /** The caller may start a check. */
  canCheck: boolean;
  checking: boolean;
  onCheck: () => void;
}

/** Known security problems of the installed packages: one state, and the list only when there is one. */
export const SecurityCheckSection: React.FC<SecurityCheckSectionProps> = ({
  state,
  advisories,
  canCheck,
  checking,
  onCheck,
}) => {
  const checked = Boolean(state.lastRunAt);
  return (
    <SettingsSection
      id="audit"
      title="Security check"
      description="Once a day, Checkstack looks for known security problems in the installed packages and notifies the people who manage them."
      actions={
        canCheck ? (
          <Button type="button" variant="secondary" onClick={onCheck} disabled={checking}>
            {checking ? <Spinner icon={RefreshCw} /> : <RefreshCw className="h-4 w-4" />}
            {checking ? "Checking..." : "Check now"}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusBadge
            status={
              checked
                ? auditPostureKind({ total: advisories.length, counts: state.counts })
                : "neutral"
            }
            label={securityCheckWord({ checked, total: advisories.length })}
          />
          {state.lastRunAt && (
            <span className="text-sm text-muted-foreground">
              Last check: {formatDateTime(state.lastRunAt)}
            </span>
          )}
        </div>
        {state.errorMessage && (
          <FormError>The last check failed: {state.errorMessage}</FormError>
        )}
        {advisories.length > 0 && <AuditAdvisoriesTable advisories={advisories} />}
      </div>
    </SettingsSection>
  );
};
