import React from "react";
import { Plus, Trash} from "lucide-react";
import {
  Button,
  FormRow,
  Input,
  NumberInput,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
} from "@checkstack/ui";
import { REDUCERS, type Reducer } from "@checkstack/dashboards-common";
import { UNIT_OPTIONS } from "../lib/format";
import {
  THRESHOLD_CSS,
  THRESHOLD_LABELS,
  ThresholdColorSchema,
  type ThresholdColor,
  type Thresholds,
} from "../lib/thresholds";

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ id: T; label: string }>;
  onChange: (value: T) => void;
  hint?: string;
}) {
  return (
    <FormRow label={label} hint={hint} size="sm">
      <Select
        value={value}
        onValueChange={(v) => {
          const match = options.find((o) => o.id === v);
          if (match) onChange(match.id);
        }}
      >
        <SelectTrigger className="text-sm" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormRow>
  );
}

/** Segmented control for 2-4 short choices. */
export function SegmentedField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ id: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <FormRow label={label} size="sm">
      <SegmentedControl
        size="sm"
        className="flex w-full [&>button]:flex-1"
        ariaLabel={label}
        value={value}
        options={options.map((o) => ({ value: o.id, label: o.label }))}
        onValueChange={onChange}
      />
    </FormRow>
  );
}

export const ToggleField: React.FC<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <FormRow label={label} inline size="sm">
    <Toggle checked={checked} onCheckedChange={onChange} ariaLabel={label} />
  </FormRow>
);

/** A labelled number option; blank clears it when `optional`. */
export const NumberField: React.FC<{
  label: string;
  value: number | undefined;
  onChange: (value?: number) => void;
  optional?: boolean;
  placeholder?: string;
  min?: number;
  max?: number;
  integer?: boolean;
}> = ({ label, value, onChange, optional, placeholder, min, max, integer }) => (
  <FormRow label={label} size="sm">
    <NumberInput
      controlSize="sm"
      ariaLabel={label}
      value={value ?? null}
      onValueChange={(next) => onChange(next ?? undefined)}
      optional={optional}
      placeholder={placeholder ?? (optional ? "auto" : undefined)}
      min={min}
      max={max}
      integer={integer}
    />
  </FormRow>
);

export const UnitField: React.FC<{
  value: string;
  onChange: (unit: string) => void;
}> = ({ value, onChange }) => {
  const known = UNIT_OPTIONS.some((u) => u.id === value);
  return (
    <div className="space-y-2">
      <SelectField
        label="Unit"
        value={known ? value : "__custom"}
        options={[...UNIT_OPTIONS, { id: "__custom", label: "Custom suffix…" }]}
        onChange={(v) => onChange(v === "__custom" ? "" : v)}
      />
      {!known && (
        <Input
          className="text-sm"
          placeholder="e.g. rpm"
          value={value}
          maxLength={32}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
};

export const ReducerField: React.FC<{
  value: Reducer;
  onChange: (reducer: Reducer) => void;
}> = ({ value, onChange }) => (
  <SelectField
    label="Calculation"
    hint="How each series is reduced to one value"
    value={value}
    options={REDUCERS}
    onChange={onChange}
  />
);

const COLOR_OPTIONS = ThresholdColorSchema.options.map((c) => ({
  id: c,
  label: THRESHOLD_LABELS[c],
}));

const ColorDot: React.FC<{ color: ThresholdColor }> = ({ color }) => (
  <span
    className="inline-block h-3 w-3 shrink-0 rounded-sm ring-1 ring-border"
    style={{ background: THRESHOLD_CSS[color] }}
  />
);

const ColorSelect: React.FC<{
  value: ThresholdColor;
  onChange: (c: ThresholdColor) => void;
}> = ({ value, onChange }) => (
  <Select
    value={value}
    onValueChange={(v) => {
      const parsed = ThresholdColorSchema.safeParse(v);
      if (parsed.success) onChange(parsed.data);
    }}
  >
    <SelectTrigger className="w-28 text-sm">
      <span className="flex items-center gap-2">
        <ColorDot color={value} />
        {THRESHOLD_LABELS[value]}
      </span>
    </SelectTrigger>
    <SelectContent>
      {COLOR_OPTIONS.map((o) => (
        <SelectItem key={o.id} value={o.id}>
          <span className="flex items-center gap-2">
            <ColorDot color={o.id} />
            {o.label}
          </span>
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

/** Grafana-style threshold steps editor (base + ascending steps). */
export const ThresholdsField: React.FC<{
  value: Thresholds;
  onChange: (value: Thresholds) => void;
}> = ({ value, onChange }) => {
  const enabled = value.mode !== "none";
  const sorted = value.steps.toSorted((a, b) => b.value - a.value);
  return (
    <div className="space-y-3">
      <ToggleField
        label="Color by thresholds"
        checked={enabled}
        onChange={(checked) => onChange({ ...value, mode: checked ? "absolute" : "none" })}
      />
      {enabled && (
        <div className="space-y-2">
          {sorted.map((step) => {
            const index = value.steps.indexOf(step);
            return (
              <div key={index} className="flex items-center gap-2">
                <ColorSelect
                  value={step.color}
                  onChange={(color) =>
                    onChange({
                      ...value,
                      steps: value.steps.map((s, i) => (i === index ? { ...s, color } : s)),
                    })
                  }
                />
                <NumberInput
                  controlSize="sm"
                  className="flex-1"
                  ariaLabel="Threshold value"
                  value={step.value}
                  onValueChange={(n) => {
                    if (n === null) return;
                    onChange({
                      ...value,
                      steps: value.steps.map((s, i) => (i === index ? { ...s, value: n } : s)),
                    });
                  }}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Remove threshold"
                  onClick={() =>
                    onChange({ ...value, steps: value.steps.filter((_, i) => i !== index) })
                  }
                >
                  <Trash className="h-3.5 w-3.5" />
                </Button>
              </div>
            );
          })}
          <div className="flex items-center gap-2">
            <ColorSelect value={value.base} onChange={(base) => onChange({ ...value, base })} />
            <span className="flex-1 text-xs text-muted-foreground">Base (below all steps)</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            disabled={value.steps.length >= 10}
            onClick={() => {
              const top = Math.max(0, ...value.steps.map((s) => s.value));
              onChange({
                ...value,
                steps: [...value.steps, { value: top + 10, color: "warn" }],
              });
            }}
          >
            <Plus className="mr-1 h-3.5 w-3.5" /> Add threshold
          </Button>
        </div>
      )}
    </div>
  );
};

/** Centered muted placeholder used by every visualization. */
export const PanelMessage: React.FC<{
  title: string;
  description?: string;
  icon?: React.ReactNode;
}> = ({ title, description, icon }) => (
  <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-4 text-center">
    {icon && <div className="mb-1 text-muted-foreground/60">{icon}</div>}
    <p className="text-sm font-medium text-muted-foreground">{title}</p>
    {description && <p className="max-w-xs text-xs text-muted-foreground">{description}</p>}
  </div>
);
