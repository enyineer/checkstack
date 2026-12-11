import React from "react";
import type { StateThresholds } from "@checkstack/healthcheck-common";
import {
  clampRecoverySeconds,
  describeAutomaticRecovery,
  isValidRecoverySeconds,
  parseRunCount,
  runCountError,
  thresholdCountsValid,
} from "./assignment-editor.logic";

import {
  Button,
  DurationInput,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
} from "@checkstack/ui";

interface ThresholdsPanelProps {
  thresholds: StateThresholds;
  onChange: (thresholds: StateThresholds) => void;
  /** Recovery time in seconds; null = Automatic. */
  recoverySeconds: number | null;
  onRecoveryChange: (recoverySeconds: number | null) => void;
  /** The check's run interval, to explain what Automatic means for it. */
  intervalSeconds: number;
  onSave: () => void;
  saving: boolean;
  isLocked?: boolean;
}

/**
 * Panel for configuring health check evaluation thresholds (when a failure
 * opens a problem) and the recovery time (when the problem closes again).
 * Supports two modes: consecutive (streak-based) and window (count in last N runs).
 */
export const ThresholdsPanel: React.FC<ThresholdsPanelProps> = ({
  thresholds,
  onChange,
  recoverySeconds,
  onRecoveryChange,
  intervalSeconds,
  onSave,
  saving,
  isLocked,
}) => {
  const windowError =
    thresholds.mode === "window"
      ? runCountError({ value: thresholds.windowSize, min: 3, max: 100 })
      : undefined;
  return (
    <div className="p-6 space-y-4">
      <div>
        <h3 className="text-sm font-semibold">State thresholds</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Configure how health check results determine the system&apos;s status.
        </p>
      </div>

      {/* Mode Selector */}
      <div className="p-4 bg-surface-inset rounded-lg border">
        <div className="flex items-center gap-2 mb-2">
          <Label className="text-sm font-medium">Evaluation mode</Label>
          <Tooltip content="How health status is calculated based on check results" />
        </div>
        <Select
          value={thresholds.mode}
          onValueChange={(value: "consecutive" | "window") => {
            if (value === "consecutive") {
              onChange({
                mode: "consecutive",
                degraded: { minFailureCount: 2 },
                unhealthy: { minFailureCount: 5 },
              });
            } else {
              onChange({
                mode: "window",
                windowSize: 10,
                degraded: { minFailureCount: 3 },
                unhealthy: { minFailureCount: 7 },
              });
            }
          }}
          disabled={saving || isLocked}
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="consecutive">
              Consecutive (streak-based)
            </SelectItem>
            <SelectItem value="window">
              Window (count in last N runs)
            </SelectItem>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground mt-2">
          {thresholds.mode === "consecutive"
            ? "Status changes when a streak of consecutive results is reached."
            : "Status is based on how many failures occur within a rolling window."}
        </p>
      </div>

      {/* Threshold Cards */}
      {thresholds.mode === "consecutive" ? (
        <div className="space-y-3">
          <ThresholdCard
            status="warning"
            label="Degraded"
            tooltip="System becomes degraded after this many consecutive failures"
            value={thresholds.degraded.minFailureCount}
            suffix="consecutive ✗"
            onChange={(v) =>
              onChange({ ...thresholds, degraded: { minFailureCount: v } })
            }
            disabled={saving || isLocked}
          />
          <ThresholdCard
            status="destructive"
            label="Unhealthy"
            tooltip="System becomes unhealthy after this many consecutive failures"
            value={thresholds.unhealthy.minFailureCount}
            suffix="consecutive ✗"
            onChange={(v) =>
              onChange({ ...thresholds, unhealthy: { minFailureCount: v } })
            }
            disabled={saving || isLocked}
          />
        </div>
      ) : (
        <div className="space-y-3">
          {/* Window Size */}
          <div className="p-3 rounded-lg border bg-surface-inset">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">Window size</span>
                <Tooltip content="How many recent runs to analyze when calculating status" />
              </div>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  inputMode="numeric"
                  aria-label="Window size in runs"
                  value={thresholds.windowSize}
                  invalid={windowError !== undefined}
                  onChange={(e) =>
                    onChange({
                      ...thresholds,
                      windowSize: parseRunCount({ raw: e.target.value, fallback: 10 }),
                    })
                  }
                  disabled={saving || isLocked}
                  className="h-8 w-16 text-center"
                />
                <span className="text-xs text-muted-foreground">runs</span>
              </div>
            </div>
            {windowError && (
              <p className="mt-2 text-xs text-destructive">{windowError}</p>
            )}
          </div>

          <ThresholdCard
            status="warning"
            label="Degraded"
            tooltip="System becomes degraded when failures in the window reach this count"
            value={thresholds.degraded.minFailureCount}
            prefix="≥"
            suffix="failures"
            onChange={(v) =>
              onChange({ ...thresholds, degraded: { minFailureCount: v } })
            }
            disabled={saving || isLocked}
          />
          <ThresholdCard
            status="destructive"
            label="Unhealthy"
            tooltip="System becomes unhealthy when failures in the window reach this count"
            value={thresholds.unhealthy.minFailureCount}
            prefix="≥"
            suffix="failures"
            onChange={(v) =>
              onChange({ ...thresholds, unhealthy: { minFailureCount: v } })
            }
            disabled={saving || isLocked}
          />
        </div>
      )}

      {/* Recovery time */}
      <div className="p-4 bg-surface-inset rounded-lg border space-y-2">
        <div className="flex items-center gap-2">
          <Label className="text-sm font-medium">Recovery time</Label>
          <Tooltip content="How long the check must stay healthy before its problem closes" />
        </div>
        <div className="flex items-center gap-2">
          <Select
            value={recoverySeconds === null ? "automatic" : "custom"}
            onValueChange={(value: "automatic" | "custom") =>
              onRecoveryChange(
                value === "automatic"
                  ? null
                  : clampRecoverySeconds({
                      seconds: describeAutomaticRecovery({ intervalSeconds }).seconds,
                    }),
              )
            }
            disabled={saving || isLocked}
          >
            <SelectTrigger className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="automatic">
                Automatic ({describeAutomaticRecovery({ intervalSeconds }).label})
              </SelectItem>
              <SelectItem value="custom">Custom</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {recoverySeconds !== null && (
          <DurationInput
            storedAs="s"
            value={recoverySeconds}
            // Stored as whole seconds; an emptied input keeps the last value.
            onChange={(next) => {
              if (next !== undefined) onRecoveryChange(Math.round(next));
            }}
            presets={["2m", "5m", "15m", "30m", "1h"]}
            min="1m"
            max="24h"
            disabled={saving || isLocked}
            unitAriaLabel="Recovery time unit"
          />
        )}
        <p className="text-xs text-muted-foreground">
          How long the check must stay healthy before the problem closes. If it
          fails again in that time, the same problem continues and nobody is
          notified. Automatic is about 2 runs, between 2 and 30 minutes; a custom
          time is 1 minute to 24 hours.
        </p>
      </div>

      {/* Save Button */}
      <div className="flex justify-end pt-2 border-t">
        <Button
          size="sm"
          onClick={onSave}
          disabled={
            saving ||
            isLocked ||
            !thresholdCountsValid({ thresholds }) ||
            (recoverySeconds !== null &&
              !isValidRecoverySeconds({ seconds: recoverySeconds }))
          }
        >
          {saving ? "Saving..." : "Save"}
        </Button>
      </div>
    </div>
  );
};

// =============================================================================
// THRESHOLD CARD — Shared sub-component
// =============================================================================

const STATUS_STYLES = {
  warning: {
    dot: "bg-warning",
    text: "text-warning",
    border: "border-warning/30",
    bg: "bg-warning/5",
  },
  destructive: {
    dot: "bg-destructive",
    text: "text-destructive",
    border: "border-destructive/30",
    bg: "bg-destructive/5",
  },
} as const;

function ThresholdCard({
  status,
  label,
  tooltip,
  value,
  prefix,
  suffix,
  onChange,
  disabled,
}: {
  status: keyof typeof STATUS_STYLES;
  label: string;
  tooltip: string;
  value: number;
  prefix?: string;
  suffix: string;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const styles = STATUS_STYLES[status];
  const error = runCountError({ value, min: 1 });
  return (
    <div className={`p-3 rounded-lg border ${styles.border} ${styles.bg}`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className={`h-2 w-2 rounded-sm ${styles.dot}`} />
          <span className={`text-sm font-medium ${styles.text}`}>{label}</span>
          <Tooltip content={tooltip} />
        </div>
        <div className="flex items-center gap-2">
          {prefix && (
            <span className="text-xs text-muted-foreground">{prefix}</span>
          )}
          <Input
            type="number"
            inputMode="numeric"
            aria-label={`${label} threshold`}
            value={value}
            invalid={error !== undefined}
            onChange={(e) => onChange(parseRunCount({ raw: e.target.value, fallback: 1 }))}
            disabled={disabled}
            className="h-8 w-16 text-center"
          />
          <span className="text-xs text-muted-foreground w-20">{suffix}</span>
        </div>
      </div>
      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
    </div>
  );
}

// Re-export DEFAULT_STATE_THRESHOLDS for convenience
export { DEFAULT_STATE_THRESHOLDS } from "@checkstack/healthcheck-common";
