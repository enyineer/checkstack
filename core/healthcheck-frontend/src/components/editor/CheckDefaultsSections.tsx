import React from "react";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import {
  DEFAULT_NOTIFICATION_POLICY,
  DEFAULT_RETENTION_CONFIG,
  healthcheckRoutes,
  type AssignmentDefaults,
  type NotificationPolicy,
  type StateThresholds,
} from "@checkstack/healthcheck-common";
import { Button, SegmentedControl, Subheading, linkClass } from "@checkstack/ui";
import {
  NotificationPolicyEditor,
  RecoveryEditor,
  RetentionEditor,
  ThresholdsEditor,
} from "../assignments/SettingEditors";

export interface CheckDefaultsProps {
  defaults: AssignmentDefaults;
  onChange: (next: AssignmentDefaults) => void;
  intervalSeconds: number;
  /** The thresholds of the check type while none are set; omitted, the platform's. */
  strategyThresholds?: StateThresholds | undefined;
  /** The platform-wide notification defaults (for "Platform defaults"). */
  platformNotificationPolicy: NotificationPolicy | undefined;
  readOnly: boolean;
}

/** `defaults` without `key` (back to the platform default). */
function without<K extends keyof AssignmentDefaults>(defaults: AssignmentDefaults, key: K): AssignmentDefaults {
  const { [key]: _removed, ...rest } = defaults;
  return rest;
}

function describePolicy(policy: NotificationPolicy): string {
  return policy.suppressDeEscalations
    ? "An improvement that is not a full recovery (from down to degraded) notifies nobody."
    : "Every status change notifies the check's followers.";
}

/**
 * "Alerting": when the check's status changes on a system and who hears
 * about it. These are the check's defaults; a system can override each one
 * in its settings sheet.
 */
export function AlertingSection({
  defaults,
  onChange,
  intervalSeconds,
  strategyThresholds,
  platformNotificationPolicy,
  readOnly,
}: CheckDefaultsProps): React.ReactElement {
  const platformPolicy = platformNotificationPolicy ?? DEFAULT_NOTIFICATION_POLICY;
  return (
    <>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Subheading>Status changes after</Subheading>
          {defaults.stateThresholds && !readOnly && (
            <Button variant="ghost" size="sm" onClick={() => onChange(without(defaults, "stateThresholds"))}>
              Reset to default
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Each run gets a verdict: passed, degraded or failed. The check&apos;s status on a system changes only after
          several failed runs, so one blip does not page anyone.
        </p>
        <ThresholdsEditor
          idPrefix="hc-defaults-thresholds"
          value={defaults.stateThresholds ?? null}
          strategyThresholds={strategyThresholds}
          intervalSeconds={intervalSeconds}
          disabled={readOnly}
          onChange={(stateThresholds) => onChange({ ...defaults, stateThresholds })}
        />
      </div>
      <div className="space-y-2">
        <Subheading>Recovery</Subheading>
        <RecoveryEditor
          idPrefix="hc-defaults"
          value={defaults.recoverySeconds ?? null}
          intervalSeconds={intervalSeconds}
          disabled={readOnly}
          onChange={(recoverySeconds) =>
            onChange(recoverySeconds === null ? without(defaults, "recoverySeconds") : { ...defaults, recoverySeconds })
          }
        />
      </div>
      <div className="space-y-2">
        <Subheading>Notifications</Subheading>
        <SegmentedControl
          ariaLabel="Notifications"
          size="sm"
          value={defaults.notificationPolicy ? "override" : "platform"}
          options={[
            { value: "platform", label: "Platform defaults", disabled: readOnly },
            { value: "override", label: "Override", disabled: readOnly },
          ]}
          onValueChange={(choice) =>
            onChange(
              choice === "platform"
                ? without(defaults, "notificationPolicy")
                : { ...defaults, notificationPolicy: platformPolicy },
            )
          }
        />
        {defaults.notificationPolicy ? (
          <NotificationPolicyEditor
            idPrefix="hc-defaults-notifications"
            value={defaults.notificationPolicy}
            disabled={readOnly}
            onChange={(notificationPolicy) => onChange({ ...defaults, notificationPolicy })}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            {describePolicy(platformPolicy)}{" "}
            <Link
              to={resolveRoute(healthcheckRoutes.routes.healthChecksSection, { section: "notification-defaults" })}
              className={linkClass}
            >
              Change the platform defaults
            </Link>
          </p>
        )}
      </div>
    </>
  );
}

/** "More": how long run data is kept (the check default). */
export function RetentionDefault({
  defaults,
  onChange,
  readOnly,
}: Pick<CheckDefaultsProps, "defaults" | "onChange" | "readOnly">): React.ReactElement {
  return (
    <div className="space-y-2">
      <Subheading>Data retention</Subheading>
      <SegmentedControl
        ariaLabel="Data retention"
        size="sm"
        value={defaults.retentionConfig ? "custom" : "platform"}
        options={[
          { value: "platform", label: "Platform default", disabled: readOnly },
          { value: "custom", label: "Custom", disabled: readOnly },
        ]}
        onValueChange={(choice) =>
          onChange(
            choice === "platform"
              ? without(defaults, "retentionConfig")
              : { ...defaults, retentionConfig: DEFAULT_RETENTION_CONFIG },
          )
        }
      />
      {defaults.retentionConfig ? (
        <RetentionEditor
          idPrefix="hc-defaults-retention"
          value={defaults.retentionConfig}
          disabled={readOnly}
          onChange={(retentionConfig) => onChange({ ...defaults, retentionConfig })}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Raw runs for {DEFAULT_RETENTION_CONFIG.rawRetentionDays} days, hourly summaries for{" "}
          {DEFAULT_RETENTION_CONFIG.hourlyRetentionDays} days, daily summaries for{" "}
          {DEFAULT_RETENTION_CONFIG.dailyRetentionDays} days.
        </p>
      )}
    </div>
  );
}
