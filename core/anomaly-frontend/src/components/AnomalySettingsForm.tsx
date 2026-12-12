import {
  Label,
  Toggle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import type { AnomalyFieldConfig } from "@checkstack/anomaly-common";
import { AnomalyFieldOverridesEditor } from "./AnomalyFieldOverridesEditor";
import type { AnomalyFieldMeta } from "./useAnomalyFields";
import type { FieldOverrideErrors } from "./settingsValidation.logic";

export interface AnomalySettingsFormValues {
  enabled: boolean;
  baselineWindow: string;
  notify: boolean;
  fieldOverrides: Record<string, AnomalyFieldConfig>;
}

export interface AnomalySettingsFormProps {
  values: AnomalySettingsFormValues;
  onChange: <K extends keyof AnomalySettingsFormValues>(
    key: K,
    value: AnomalySettingsFormValues[K],
  ) => void;
  availableFields: AnomalyFieldMeta[];
  isLocked?: boolean;
  /** Copy variant: the check's defaults vs one system's own settings. */
  variant: "template" | "assignment";
  /** Per-field problems of the last save attempt. */
  fieldErrors?: FieldOverrideErrors;
}

const COPY = {
  template: {
    enabledLabel: "Enable anomaly detection by default",
    enabledDescription:
      "Watch every system this check runs on for results that differ from their usual behavior.",
    fieldOverridesTitle: "Per-metric settings",
    fieldOverridesDescription:
      "Tune anomaly detection for specific metrics. Each metric uses its recommended settings until you change it here.",
    notifyLabel: "Send notifications on confirmed anomalies",
    notifyDescription:
      "Notify the followers of the system when an anomaly transitions to confirmed.",
  },
  assignment: {
    enabledLabel: "Use different settings on this system",
    enabledDescription:
      "Watch this check's results on this one system with its own settings.",
    fieldOverridesTitle: "Per-metric settings on this system",
    fieldOverridesDescription:
      "Change anomaly settings for specific metrics on this system only. Other systems that run this check are unaffected.",
    notifyLabel: "Send notifications on confirmed anomalies",
    notifyDescription:
      "Notify the followers of this system when an anomaly transitions to confirmed.",
  },
} as const;

const BASELINE_WINDOW_OPTIONS: { value: string; label: string }[] = [
  { value: "1d", label: "1 day" },
  { value: "3d", label: "3 days" },
  { value: "7d", label: "7 days (recommended)" },
  { value: "14d", label: "14 days" },
  { value: "30d", label: "30 days" },
];

export function AnomalySettingsForm({
  values,
  onChange,
  availableFields,
  isLocked,
  variant,
  fieldErrors,
}: AnomalySettingsFormProps) {
  const copy = COPY[variant];
  const { enabled, baselineWindow, notify, fieldOverrides } = values;

  const handleFieldChange = (
    field: string,
    override: AnomalyFieldConfig | undefined,
  ) => {
    const next = { ...fieldOverrides };
    if (override === undefined) delete next[field];
    else next[field] = override;
    onChange("fieldOverrides", next);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-lg border border-border/70 bg-card p-[var(--d-pad)]">
        <div className="space-y-0.5">
          <Label className="text-base font-medium">{copy.enabledLabel}</Label>
          <div className="text-sm text-muted-foreground">
            {copy.enabledDescription}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium">
            {enabled ? "Enabled" : "Disabled"}
          </span>
          <Toggle
            aria-label={copy.enabledLabel}
            checked={enabled}
            onCheckedChange={(val) => onChange("enabled", val)}
            disabled={isLocked}
          />
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2 rounded-lg border border-border/70 bg-card p-[var(--d-pad)]">
        <div className="space-y-2">
          <Label htmlFor="baselineWindow" className="text-sm font-medium">
            Baseline window
          </Label>
          <Select
            value={baselineWindow}
            onValueChange={(val) => onChange("baselineWindow", val)}
            disabled={!enabled || isLocked}
          >
            <SelectTrigger id="baselineWindow" className="h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BASELINE_WINDOW_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            How much history to use when computing each metric's baseline.
            Longer windows are smoother but slower to react to legitimate
            changes.
          </p>
        </div>

        <div className="flex items-center justify-between md:col-span-1">
          <div className="space-y-0.5">
            <Label className="text-sm font-medium">{copy.notifyLabel}</Label>
            <div className="text-xs text-muted-foreground">
              {copy.notifyDescription}
            </div>
          </div>
          <Toggle
            aria-label={copy.notifyLabel}
            checked={notify}
            onCheckedChange={(val) => onChange("notify", val)}
            disabled={!enabled || isLocked}
          />
        </div>
      </div>

      <AnomalyFieldOverridesEditor
        title={copy.fieldOverridesTitle}
        description={copy.fieldOverridesDescription}
        availableFields={availableFields}
        fieldOverrides={fieldOverrides}
        onFieldChange={handleFieldChange}
        fieldErrors={fieldErrors}
        parentEnabled={enabled}
        isLocked={isLocked}
      />
    </div>
  );
}
