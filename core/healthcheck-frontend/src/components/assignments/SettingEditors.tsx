import React from "react";
import { defineForm } from "@checkstack/common";
import {
  DEFAULT_STATE_THRESHOLDS,
  NotificationPolicySchema,
  type NotificationPolicy,
  type RetentionConfig,
  type StateThresholds,
} from "@checkstack/healthcheck-common";
import {
  Checkbox,
  DurationInput,
  DynamicForm,
  Input,
  Label,
  NumberInput,
  SegmentedControl,
  type JsonSchema,
} from "@checkstack/ui";
import { Satellite, Server } from "lucide-react";
import {
  clampRecoverySeconds,
  clampRetention,
  describeAutomaticRecovery,
  describeRunCount,
  retentionBounds,
  runCountError,
  type RetentionTierField,
} from "./assignment-editor.logic";
import { modeFromEnvironmentIds, type EnvironmentSelectorMode } from "./environment-selector.logic";

/**
 * Controlled editors of the per-system settings, used twice: for "For all
 * systems" (the check's `assignmentDefaults`) and in the per-system sheet
 * (an override). None of them saves: the page's one Save writes everything.
 */

// --- Thresholds -------------------------------------------------------------------

export interface ThresholdsEditorProps {
  value: StateThresholds | null;
  onChange: (next: StateThresholds) => void;
  intervalSeconds: number;
  disabled?: boolean;
  idPrefix: string;
}

/** When the check's status changes: counts of failed runs, with the time they take. */
export function ThresholdsEditor({
  value,
  onChange,
  intervalSeconds,
  disabled,
  idPrefix,
}: ThresholdsEditorProps): React.ReactElement {
  const thresholds = value ?? DEFAULT_STATE_THRESHOLDS;
  const windowSize = thresholds.mode === "window" ? thresholds.windowSize : undefined;
  const row = (status: "degraded" | "unhealthy") => {
    const runs = thresholds[status].minFailureCount;
    const error = runCountError({ value: runs, min: 1, ...(windowSize ? { max: windowSize } : {}) });
    const id = `${idPrefix}-${status}`;
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Label htmlFor={id} className="w-24 text-sm">
          {status === "degraded" ? "Degraded" : "Unhealthy"} after
        </Label>
        <NumberInput
          id={id}
          size="sm"
          integer
          min={1}
          value={runs}
          invalid={error !== undefined}
          disabled={disabled}
          className="w-20"
          aria-label={`${status === "degraded" ? "Degraded" : "Unhealthy"} after this many failed runs`}
          onChange={(next) =>
            onChange({ ...thresholds, [status]: { minFailureCount: next ?? 1 } } as StateThresholds)
          }
        />
        <span className="text-sm text-muted-foreground">
          {describeRunCount({ runs, intervalSeconds, mode: thresholds.mode, windowSize })}
        </span>
        {error && <span className="w-full text-xs text-destructive">{error}</span>}
      </div>
    );
  };
  return (
    <div className="space-y-3">
      <SegmentedControl
        ariaLabel="How failed runs count"
        size="sm"
        value={thresholds.mode}
        options={[
          { value: "consecutive", label: "In a row" },
          { value: "window", label: "Out of the last runs" },
        ]}
        onValueChange={(mode) => {
          if (disabled || mode === thresholds.mode) return;
          onChange(
            mode === "consecutive"
              ? DEFAULT_STATE_THRESHOLDS
              : { mode: "window", windowSize: 10, degraded: { minFailureCount: 3 }, unhealthy: { minFailureCount: 7 } },
          );
        }}
      />
      {thresholds.mode === "window" && (
        <div className="flex items-center gap-3">
          <Label htmlFor={`${idPrefix}-window`} className="w-24 text-sm">
            Look at the last
          </Label>
          <NumberInput
            id={`${idPrefix}-window`}
            size="sm"
            integer
            min={3}
            max={100}
            unit="runs"
            value={thresholds.windowSize}
            disabled={disabled}
            className="w-28"
            onChange={(next) => onChange({ ...thresholds, windowSize: next ?? 10 })}
          />
        </div>
      )}
      {row("degraded")}
      {row("unhealthy")}
    </div>
  );
}

// --- Recovery ---------------------------------------------------------------------

export function RecoveryEditor({
  value,
  onChange,
  intervalSeconds,
  disabled,
  idPrefix,
}: {
  value: number | null;
  onChange: (next: number | null) => void;
  intervalSeconds: number;
  disabled?: boolean;
  idPrefix: string;
}): React.ReactElement {
  const automatic = describeAutomaticRecovery({ intervalSeconds });
  return (
    <div className="space-y-2">
      <SegmentedControl
        ariaLabel="Recovery time"
        size="sm"
        value={value === null ? "automatic" : "custom"}
        options={[
          { value: "automatic", label: `Automatic (${automatic.label})` },
          { value: "custom", label: "Custom" },
        ]}
        onValueChange={(mode) => {
          if (disabled) return;
          onChange(mode === "automatic" ? null : clampRecoverySeconds({ seconds: automatic.seconds }));
        }}
      />
      {value !== null && (
        <DurationInput
          id={`${idPrefix}-recovery`}
          storedAs="s"
          value={value}
          onChange={(next) => {
            if (next !== undefined) onChange(clampRecoverySeconds({ seconds: next }));
          }}
          presets={["2m", "5m", "15m", "30m", "1h"]}
          min="1m"
          max="24h"
          disabled={disabled}
          unitAriaLabel="Recovery time unit"
        />
      )}
      <p className="text-xs text-muted-foreground">
        How long the check must stay healthy before its problem closes. Failing again in that time continues
        the same problem and notifies nobody.
      </p>
    </div>
  );
}

// --- Locations ----------------------------------------------------------------------

export interface SatelliteOption {
  id: string;
  name: string;
  region?: string;
  status?: "online" | "offline";
}

export function LocationsEditor({
  includeLocal,
  satelliteIds,
  satellites,
  onChange,
  disabled,
  idPrefix,
}: {
  includeLocal: boolean;
  satelliteIds: ReadonlyArray<string>;
  /** Satellites the caller can see. */
  satellites: ReadonlyArray<SatelliteOption>;
  onChange: (next: { includeLocal: boolean; satelliteIds: string[] }) => void;
  disabled?: boolean;
  idPrefix: string;
}): React.ReactElement {
  const [query, setQuery] = React.useState("");
  const selected = new Set(satelliteIds);
  const needle = query.trim().toLowerCase();
  const shown = satellites.filter(
    (satellite) =>
      selected.has(satellite.id) ||
      !needle ||
      satellite.name.toLowerCase().includes(needle) ||
      (satellite.region ?? "").toLowerCase().includes(needle),
  );
  const toggle = (id: string) =>
    onChange({
      includeLocal,
      satelliteIds: selected.has(id) ? satelliteIds.filter((other) => other !== id) : [...satelliteIds, id],
    });
  return (
    <div id={idPrefix} className="space-y-2">
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={includeLocal}
          disabled={disabled}
          onCheckedChange={(checked) => onChange({ includeLocal: checked, satelliteIds: [...satelliteIds] })}
        />
        <Server className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
        Local (the Checkstack server)
      </label>
      {satellites.length > 6 && (
        <Input
          aria-label="Search satellites"
          placeholder="Search satellites"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-8"
        />
      )}
      {shown.map((satellite) => (
        <label key={satellite.id} className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={selected.has(satellite.id)}
            disabled={disabled}
            onCheckedChange={() => toggle(satellite.id)}
          />
          <Satellite className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          <span className="truncate">{satellite.name}</span>
          {satellite.region && <span className="text-xs text-muted-foreground">{satellite.region}</span>}
          {satellite.status === "offline" && <span className="text-xs text-muted-foreground">(offline)</span>}
        </label>
      ))}
      {!includeLocal && satelliteIds.length === 0 && (
        <p className="text-xs text-destructive">Choose at least one location.</p>
      )}
    </div>
  );
}

// --- Environments -------------------------------------------------------------------

export function EnvironmentsEditor({
  value,
  environments,
  onChange,
  disabled,
  idPrefix,
}: {
  /** null = all; [] = none (one run without an environment); ids = only these. */
  value: string[] | null;
  environments: ReadonlyArray<{ id: string; name: string }>;
  onChange: (next: string[] | null) => void;
  disabled?: boolean;
  idPrefix: string;
}): React.ReactElement {
  const mode = modeFromEnvironmentIds(value);
  const [query, setQuery] = React.useState("");
  const selected = new Set(value);
  const needle = query.trim().toLowerCase();
  const shown = environments.filter(
    (environment) => selected.has(environment.id) || !needle || environment.name.toLowerCase().includes(needle),
  );
  const setMode = (next: EnvironmentSelectorMode) => {
    if (disabled) return;
    if (next === "all") onChange(null);
    else if (next === "none") onChange([]);
    else onChange(value && value.length > 0 ? value : environments.slice(0, 1).map((environment) => environment.id));
  };
  return (
    <div id={idPrefix} className="space-y-2">
      <SegmentedControl
        ariaLabel="Environments"
        size="sm"
        value={mode}
        options={[
          { value: "all", label: "All" },
          { value: "specific", label: "Only these" },
          { value: "none", label: "None" },
        ]}
        onValueChange={setMode}
      />
      <p className="text-xs text-muted-foreground">
        {mode === "all"
          ? "Runs once for every environment each system belongs to."
          : mode === "none"
            ? "Runs once, without an environment."
            : "Runs only for the chosen environments a system belongs to."}
      </p>
      {mode === "specific" && (
        <div className="space-y-1.5">
          {environments.length > 6 && (
            <Input
              aria-label="Search environments"
              placeholder="Search environments"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="h-8"
            />
          )}
          {shown.map((environment) => (
            <label key={environment.id} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={selected.has(environment.id)}
                disabled={disabled}
                onCheckedChange={() =>
                  onChange(
                    selected.has(environment.id)
                      ? (value ?? []).filter((id) => id !== environment.id)
                      : [...(value ?? []), environment.id],
                  )
                }
              />
              {environment.name}
            </label>
          ))}
          {environments.length === 0 && (
            <p className="text-xs text-muted-foreground">No environments you can see.</p>
          )}
        </div>
      )}
    </div>
  );
}

// --- Notifications ------------------------------------------------------------------

const notificationPolicyForm = defineForm(NotificationPolicySchema);

export function NotificationPolicyEditor({
  value,
  onChange,
  disabled,
  idPrefix,
}: {
  value: NotificationPolicy;
  onChange: (next: NotificationPolicy) => void;
  disabled?: boolean;
  idPrefix: string;
}): React.ReactElement {
  const schema = React.useMemo(() => notificationPolicyForm.toJsonSchema() as JsonSchema, []);
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <DynamicForm
        schema={schema}
        value={value}
        idPrefix={idPrefix}
        onChange={(next) => {
          const parsed = NotificationPolicySchema.safeParse(next);
          if (parsed.success) onChange(parsed.data);
        }}
      />
    </fieldset>
  );
}

// --- Retention ------------------------------------------------------------------------

const RETENTION_TIERS: ReadonlyArray<{ field: RetentionTierField; label: string; presets: readonly string[] }> = [
  { field: "rawRetentionDays", label: "Keep raw runs for", presets: ["1d", "7d", "14d", "30d"] },
  { field: "hourlyRetentionDays", label: "Keep hourly summaries for", presets: ["7d", "30d", "90d"] },
  { field: "dailyRetentionDays", label: "Keep daily summaries for", presets: ["30d", "365d", "730d", "1095d"] },
];

export function RetentionEditor({
  value,
  onChange,
  disabled,
  idPrefix,
}: {
  value: RetentionConfig;
  onChange: (next: RetentionConfig) => void;
  disabled?: boolean;
  idPrefix: string;
}): React.ReactElement {
  return (
    <div className="space-y-3">
      {RETENTION_TIERS.map((tier) => {
        const bounds = retentionBounds(tier.field);
        const id = `${idPrefix}-${tier.field}`;
        return (
          <div key={tier.field} className="space-y-1">
            <Label htmlFor={id} className="text-sm">
              {tier.label}
            </Label>
            <DurationInput
              id={id}
              storedAs="d"
              value={value[tier.field]}
              onChange={(next) => {
                if (next !== undefined) onChange(clampRetention({ value, field: tier.field, days: next }));
              }}
              presets={tier.presets}
              min={`${bounds.min}d`}
              max={`${bounds.max}d`}
              disabled={disabled}
              unitAriaLabel={`${tier.label} unit`}
            />
          </div>
        );
      })}
      <p className="text-xs text-muted-foreground">
        Older runs roll up into hourly, then daily summaries. Each tier keeps data longer than the one before; the
        others move along when you change one.
      </p>
    </div>
  );
}
