import React from "react";
import {
  DEFAULT_NOTIFICATION_POLICY,
  DEFAULT_RETENTION_CONFIG,
  INHERITABLE_FIELD_LABELS,
  describeThresholds,
  type AssignmentDefaults,
  type InheritableAssignmentField,
  type NotificationPolicy,
  type StateThresholds,
} from "@checkstack/healthcheck-common";
import {
  Button,
  Checkbox,
  SegmentedControl,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Subheading,
  Toggle,
  Label,
} from "@checkstack/ui";
import {
  effectiveRow,
  setInherited,
  type AssignmentRow,
} from "./staged-systems.logic";
import {
  EnvironmentsEditor,
  LocationsEditor,
  NotificationPolicyEditor,
  RecoveryEditor,
  RetentionEditor,
  ThresholdsEditor,
  type SatelliteOption,
} from "./SettingEditors";
import { describeAutomaticRecovery } from "./assignment-editor.logic";

export interface SystemOverridesSheetProps {
  /** The staged row being edited; `undefined` closes the sheet. */
  row: AssignmentRow | undefined;
  defaults: AssignmentDefaults;
  intervalSeconds: number;
  /** The thresholds of the check type while none are set; omitted, the platform's. */
  strategyThresholds?: StateThresholds | undefined;
  satellites: ReadonlyArray<SatelliteOption>;
  /** Set when the Checkstack server cannot run this check type. */
  localUnavailableReason?: string;
  /** The check is push-driven: no locations (satellites) apply. */
  push?: boolean;
  /** Environments the system belongs to (that the caller can see). */
  environments: ReadonlyArray<{ id: string; name: string }>;
  platformNotificationPolicy: NotificationPolicy | undefined;
  /** Why the caller cannot change this system, or undefined. */
  readOnlyReason: string | undefined;
  /** Saved check id (plugin sections need it); undefined while creating. */
  configurationId: string | undefined;
  /**
   * Where the plugin sections (`AssignmentSettingsSectionSlot`) of this
   * system are shown. The page keeps them mounted outside the sheet (see
   * `KeptMounted`) so their unsaved parts survive "Done".
   */
  pluginSectionsRef: (element: HTMLDivElement | null) => void;
  onChange: (row: AssignmentRow) => void;
  onClose: () => void;
}

/** One line describing a setting's value, for "Use check default". */
function describeValue({
  field,
  row,
  intervalSeconds,
  strategyThresholds,
  satellites,
  environments,
}: {
  field: InheritableAssignmentField;
  row: AssignmentRow;
  intervalSeconds: number;
  strategyThresholds: StateThresholds | undefined;
  satellites: ReadonlyArray<SatelliteOption>;
  environments: ReadonlyArray<{ id: string; name: string }>;
}): string {
  switch (field) {
    case "thresholds": {
      return describeThresholds({ thresholds: row.stateThresholds ?? strategyThresholds, intervalSeconds });
    }
    case "recovery": {
      return row.recoverySeconds === null
        ? `Automatic (${describeAutomaticRecovery({ intervalSeconds }).label})`
        : `${Math.round(row.recoverySeconds / 60)} min`;
    }
    case "locations": {
      const names = row.satelliteIds.map((id) => satellites.find((s) => s.id === id)?.name ?? "a satellite");
      return [...(row.includeLocal ? ["Local"] : []), ...names].join(", ") || "No location";
    }
    case "environments": {
      return row.environmentIds === null
        ? "All environments"
        : row.environmentIds.length === 0
          ? "No environment"
          : row.environmentIds.map((id) => environments.find((e) => e.id === id)?.name ?? "an environment").join(", ");
    }
    case "notifications": {
      return row.notificationPolicy
        ? row.notificationPolicy.suppressDeEscalations
          ? "Only when worse or recovered"
          : "Notify on every change"
        : "Platform defaults";
    }
    case "retention": {
      const retention = row.retentionConfig ?? DEFAULT_RETENTION_CONFIG;
      return `Raw ${retention.rawRetentionDays} days, hourly ${retention.hourlyRetentionDays}, daily ${retention.dailyRetentionDays}`;
    }
  }
}

/**
 * The per-system settings of one assigned system, in a side sheet. Each
 * setting is "Use check default" (follows "For all systems") or "Override".
 * Nothing saves here: "Done" closes the sheet and the page's Save writes it.
 */
export function SystemOverridesSheet({
  row,
  defaults,
  intervalSeconds,
  strategyThresholds,
  satellites,
  localUnavailableReason,
  push = false,
  environments,
  platformNotificationPolicy,
  readOnlyReason,
  configurationId,
  pluginSectionsRef,
  onChange,
  onClose,
}: SystemOverridesSheetProps): React.ReactElement {
  const readOnly = readOnlyReason !== undefined;
  const effective = row ? effectiveRow({ row, defaults }) : undefined;

  const setting = (field: InheritableAssignmentField, editor: React.ReactNode) => {
    if (!row || !effective) return;
    const inherited = row.inherited.includes(field);
    return (
      <section key={field} className="space-y-2 border-t border-border pt-4 first:border-t-0 first:pt-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Subheading>{INHERITABLE_FIELD_LABELS[field]}</Subheading>
          <SegmentedControl
            ariaLabel={`${INHERITABLE_FIELD_LABELS[field]}: check default or override`}
            size="sm"
            value={inherited ? "inherit" : "override"}
            options={[
              { value: "inherit", label: "Use check default", disabled: readOnly },
              { value: "override", label: "Override", disabled: readOnly },
            ]}
            onValueChange={(choice) =>
              onChange(
                setInherited({
                  row,
                  field,
                  inherit: choice === "inherit",
                  defaults,
                  strategyThresholds,
                  platformNotificationPolicy: platformNotificationPolicy ?? DEFAULT_NOTIFICATION_POLICY,
                }),
              )
            }
          />
        </div>
        {inherited ? (
          <p className="text-sm text-muted-foreground">
            {describeValue({ field, row: effective, intervalSeconds, strategyThresholds, satellites, environments })}
          </p>
        ) : (
          editor
        )}
      </section>
    );
  };

  return (
    <Sheet open={row !== undefined} onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent size="lg">
        {row && effective && (
          <>
            <SheetHeader>
              <SheetTitle>{row.systemName}</SheetTitle>
              <SheetDescription>
                {readOnlyReason ?? "Settings for this system. Use the check default or override it here."}
              </SheetDescription>
            </SheetHeader>
            <SheetBody className="space-y-4">
              <Label className="font-normal leading-normal flex items-center gap-3 text-sm">
                <Toggle
                  checked={row.enabled}
                  disabled={readOnly}
                  ariaLabel="Run on this system"
                  onCheckedChange={(enabled) => onChange({ ...row, enabled })}
                />
                {row.enabled ? "Runs on this system" : "Paused on this system"}
              </Label>
              {setting(
                "environments",
                <EnvironmentsEditor
                  idPrefix={`hc-sheet-${row.systemId}-environments`}
                  value={row.environmentIds}
                  environments={environments}
                  disabled={readOnly}
                  onChange={(environmentIds) => onChange({ ...row, environmentIds })}
                />,
              )}
              {!push &&
                setting(
                "locations",
                <LocationsEditor
                  idPrefix={`hc-sheet-${row.systemId}-locations`}
                  includeLocal={row.includeLocal}
                  satelliteIds={row.satelliteIds}
                  satellites={satellites}
                  {...(localUnavailableReason ? { localUnavailableReason } : {})}
                  disabled={readOnly}
                  onChange={({ includeLocal, satelliteIds }) => onChange({ ...row, includeLocal, satelliteIds })}
                />,
              )}
              {!push && (
                <SatelliteScopes
                  row={effective}
                  satellites={satellites}
                  environments={environments}
                  disabled={readOnly}
                  onChange={(satelliteEnvironmentIds) => onChange({ ...row, satelliteEnvironmentIds })}
                />
              )}
              {setting(
                "thresholds",
                <ThresholdsEditor
                  idPrefix={`hc-sheet-${row.systemId}-thresholds`}
                  value={row.stateThresholds}
                  strategyThresholds={strategyThresholds}
                  intervalSeconds={intervalSeconds}
                  disabled={readOnly}
                  onChange={(stateThresholds) => onChange({ ...row, stateThresholds })}
                />,
              )}
              {setting(
                "recovery",
                <RecoveryEditor
                  idPrefix={`hc-sheet-${row.systemId}`}
                  value={row.recoverySeconds}
                  intervalSeconds={intervalSeconds}
                  disabled={readOnly}
                  onChange={(recoverySeconds) => onChange({ ...row, recoverySeconds })}
                />,
              )}
              {setting(
                "notifications",
                <NotificationPolicyEditor
                  idPrefix={`hc-sheet-${row.systemId}-notifications`}
                  value={row.notificationPolicy ?? platformNotificationPolicy ?? DEFAULT_NOTIFICATION_POLICY}
                  disabled={readOnly}
                  onChange={(notificationPolicy) => onChange({ ...row, notificationPolicy })}
                />,
              )}
              {setting(
                "retention",
                <RetentionEditor
                  idPrefix={`hc-sheet-${row.systemId}-retention`}
                  value={row.retentionConfig ?? DEFAULT_RETENTION_CONFIG}
                  disabled={readOnly}
                  onChange={(retentionConfig) => onChange({ ...row, retentionConfig })}
                />,
              )}
              {configurationId && <div ref={pluginSectionsRef} className="border-t border-border pt-4 empty:hidden" />}
            </SheetBody>
            <div className="flex items-center justify-between gap-3 border-t border-border bg-card px-6 py-3">
              <span className="text-xs text-muted-foreground">Changes are saved with the page</span>
              <Button onClick={onClose}>Done</Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/**
 * Per-satellite environment scoping: a satellite that cannot reach every
 * environment (a staging-network satellite) runs only the ones it can.
 */
function SatelliteScopes({
  row,
  satellites,
  environments,
  disabled,
  onChange,
}: {
  row: AssignmentRow;
  satellites: ReadonlyArray<SatelliteOption>;
  environments: ReadonlyArray<{ id: string; name: string }>;
  disabled: boolean;
  onChange: (next: Record<string, string[] | null>) => void;
}): React.ReactElement | null {
  const assigned = satellites.filter((satellite) => row.satelliteIds.includes(satellite.id));
  if (assigned.length === 0 || environments.length < 2) return null;
  return (
    <section className="space-y-2 border-t border-border pt-4">
      <Subheading>Satellite environments</Subheading>
      <p className="text-xs text-muted-foreground">Limit a satellite to the environments it can reach.</p>
      {assigned.map((satellite) => {
        const scope = row.satelliteEnvironmentIds[satellite.id];
        const scoped = Array.isArray(scope);
        const selected = new Set(scope);
        return (
          <div key={satellite.id} className="space-y-1.5 rounded-md border border-border bg-surface-inset p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">{satellite.name}</span>
              <SegmentedControl
                ariaLabel={`${satellite.name}: environments`}
                size="sm"
                value={scoped ? "specific" : "all"}
                options={[
                  { value: "all", label: "All", disabled },
                  { value: "specific", label: "Only these", disabled },
                ]}
                onValueChange={(mode) => {
                  const next = { ...row.satelliteEnvironmentIds };
                  if (mode === "all") delete next[satellite.id];
                  else next[satellite.id] = environments.map((environment) => environment.id);
                  onChange(next);
                }}
              />
            </div>
            {scoped && (
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {environments.map((environment) => (
                  <Label key={environment.id} className="font-normal leading-normal flex items-center gap-2 text-xs">
                    <Checkbox
                      checked={selected.has(environment.id)}
                      disabled={disabled}
                      onCheckedChange={() =>
                        onChange({
                          ...row.satelliteEnvironmentIds,
                          [satellite.id]: selected.has(environment.id)
                            ? [...selected].filter((id) => id !== environment.id)
                            : [...selected, environment.id],
                        })
                      }
                    />
                    {environment.name}
                  </Label>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
