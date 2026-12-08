import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
  cn,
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

/** A labelled row in an options editor. */
export const Field: React.FC<{
  label: string;
  hint?: string;
  children: React.ReactNode;
  inline?: boolean;
}> = ({ label, hint, children, inline }) => (
  <div className={cn(inline ? "flex items-center justify-between gap-3" : "space-y-1.5")}>
    <div>
      <Label className="text-xs font-medium">{label}</Label>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
    {children}
  </div>
);

/** Collapsible group of fields, Grafana-style. */
export const OptionGroup: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <section className="space-y-3 border-b border-border pb-4 last:border-b-0">
    <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
      {title}
    </h4>
    {children}
  </section>
);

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
    <Field label={label} hint={hint}>
      <Select
        value={value}
        onValueChange={(v) => {
          const match = options.find((o) => o.id === v);
          if (match) onChange(match.id);
        }}
      >
        <SelectTrigger className="h-8 text-sm">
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
    </Field>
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
    <Field label={label}>
      <div className="inline-flex w-full rounded-md border border-border bg-surface-inset p-0.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={cn(
              "flex-1 rounded border px-2 py-1 text-xs font-medium transition-colors",
              o.id === value
                ? "border-border bg-card text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </Field>
  );
}

export const ToggleField: React.FC<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <Field label={label} inline>
    <Toggle checked={checked} onCheckedChange={onChange} aria-label={label} />
  </Field>
);

/**
 * Number input that commits on blur/enter and allows an empty value
 * (`undefined`) when `optional`.
 */
export const NumberField: React.FC<{
  label: string;
  value: number | undefined;
  onChange: (value?: number) => void;
  optional?: boolean;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
}> = ({ label, value, onChange, optional, placeholder, min, max, step }) => {
  const [draft, setDraft] = useState(value === undefined ? "" : String(value));
  // Follow external value changes (render-phase guard, no effect): only a
  // genuinely new value replaces what the user is typing.
  const [seenValue, setSeenValue] = useState(value);
  if (seenValue !== value) {
    setSeenValue(value);
    setDraft(value === undefined ? "" : String(value));
  }
  const commit = () => {
    if (draft.trim() === "") {
      if (optional) onChange();
      else setDraft(value === undefined ? "" : String(value));
      return;
    }
    const n = Number(draft);
    if (!Number.isFinite(n)) {
      setDraft(value === undefined ? "" : String(value));
      return;
    }
    const clamped = Math.min(max ?? n, Math.max(min ?? n, n));
    onChange(clamped);
  };
  return (
    <Field label={label}>
      <Input
        className="h-8 text-sm"
        inputMode="decimal"
        value={draft}
        placeholder={placeholder ?? (optional ? "auto" : undefined)}
        step={step}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
    </Field>
  );
};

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
          className="h-8 text-sm"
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
    <SelectTrigger className="h-8 w-28 text-sm">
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
                <Input
                  className="h-8 flex-1 text-sm"
                  type="number"
                  value={step.value}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (!Number.isFinite(n)) return;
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
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            );
          })}
          <div className="flex items-center gap-2">
            <ColorSelect value={value.base} onChange={(base) => onChange({ ...value, base })} />
            <span className="flex-1 text-xs text-muted-foreground">Base (below all steps)</span>
          </div>
          <Button
            variant="outline"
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
    {description && <p className="max-w-xs text-xs text-muted-foreground/80">{description}</p>}
  </div>
);
