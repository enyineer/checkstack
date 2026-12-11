import React from "react";
import type { DurationLiteral } from "@checkstack/common";
import { Button, DurationInput, LoadingSpinner } from "@checkstack/ui";

export interface RetentionData {
  rawRetentionDays: number;
  hourlyRetentionDays: number;
  dailyRetentionDays: number;
  isCustom: boolean;
}

interface RetentionPanelProps {
  data: RetentionData | undefined;
  onFieldChange: (field: string, value: number) => void;
  onSave: () => void;
  onReset: () => void;
  saving: boolean;
  isLocked?: boolean;
}

/**
 * Panel for configuring tiered retention periods (raw → hourly → daily).
 */
export const RetentionPanel: React.FC<RetentionPanelProps> = ({
  data,
  onFieldChange,
  onSave,
  onReset,
  saving,
  isLocked,
}) => {
  if (!data) {
    return (
      <div className="flex justify-center py-12">
        <LoadingSpinner />
      </div>
    );
  }

  const isValidHierarchy =
    data.rawRetentionDays < data.hourlyRetentionDays &&
    data.hourlyRetentionDays < data.dailyRetentionDays;
  const inBounds = TIERS.every(
    (tier) => data[tier.field] >= tier.min && data[tier.field] <= tier.max,
  );

  return (
    <div className="p-6 space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Data retention</h3>
        <p className="text-xs text-muted-foreground mt-1">
          Configure how long health check run data is retained at each
          aggregation tier.
        </p>
      </div>

      {!data.isCustom && (
        <div className="rounded-md bg-surface-inset p-3 text-sm text-muted-foreground">
          Using default retention settings. Customize below to override.
        </div>
      )}

      {!isValidHierarchy && (
        <div className="rounded-md bg-destructive/10 border border-destructive/30 p-3 text-sm text-destructive">
          Retention periods must increase: Raw &lt; Hourly &lt; Daily
        </div>
      )}

      {TIERS.map((tier) => (
        <RetentionTier
          key={tier.field}
          {...tier}
          value={data[tier.field]}
          onChange={(v) => onFieldChange(tier.field, v)}
          disabled={saving || isLocked}
        />
      ))}

      {/* Actions */}
      <div className="flex justify-between pt-2 border-t">
        <Button
          variant="ghost"
          size="sm"
          onClick={onReset}
          disabled={saving || isLocked || !data.isCustom}
        >
          Reset to defaults
        </Button>
        <Button
          size="sm"
          onClick={onSave}
          disabled={saving || isLocked || !isValidHierarchy || !inBounds}
        >
          {saving ? "Saving..." : "Save retention"}
        </Button>
      </div>
    </div>
  );
};

// =============================================================================
// RETENTION TIERS
// =============================================================================

type RetentionField = "rawRetentionDays" | "hourlyRetentionDays" | "dailyRetentionDays";

/** The tiers, their bounds (as `RetentionConfigSchema` enforces) and quick picks. */
const TIERS: ReadonlyArray<{
  field: RetentionField;
  label: string;
  description: string;
  min: number;
  max: number;
  presets: readonly DurationLiteral[];
}> = [
  {
    field: "rawRetentionDays",
    label: "Raw data retention",
    description: "Individual run data before hourly aggregation",
    min: 1,
    max: 30,
    presets: ["1d", "7d", "14d", "30d"],
  },
  {
    field: "hourlyRetentionDays",
    label: "Hourly aggregates",
    description: "Hourly stats before daily rollup",
    min: 7,
    max: 365,
    presets: ["7d", "30d", "90d", "365d"],
  },
  {
    field: "dailyRetentionDays",
    label: "Daily aggregates",
    description: "Long-term storage before deletion",
    min: 30,
    max: 1095,
    presets: ["30d", "365d", "730d", "1095d"],
  },
];

function RetentionTier({
  field,
  label,
  description,
  value,
  min,
  max,
  presets,
  onChange,
  disabled,
}: {
  field: RetentionField;
  label: string;
  description: string;
  value: number;
  min: number;
  max: number;
  presets: readonly DurationLiteral[];
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const id = `retention-${field}`;
  return (
    <div className="p-3 rounded-lg border bg-surface-inset space-y-2">
      <div>
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <DurationInput
        id={id}
        storedAs="d"
        value={value}
        // Days are stored whole; an emptied input keeps the last value.
        onChange={(next) => {
          if (next !== undefined) onChange(Math.round(next));
        }}
        presets={presets}
        min={`${min}d`}
        max={`${max}d`}
        disabled={disabled}
      />
    </div>
  );
}

export { DEFAULT_RETENTION_CONFIG } from "@checkstack/healthcheck-common";
