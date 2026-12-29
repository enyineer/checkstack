import React, { useId, useState } from "react";
import {
  cn,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useTextDraft,
} from "@checkstack/ui";
import { AlertTriangle, CheckCircle2, MinusCircle, XCircle } from "lucide-react";
import type { AssertableFieldDto, RuleState } from "@checkstack/common";
import { filterPathSuggestions, type PathSuggestion } from "./path-suggestions.logic";
import {
  valueFromInputText,
  valueInputKind,
  valueToInputText,
  type ValueInputKind,
} from "./rule-fields.logic";
import type { ItemVerdict } from "./rule-verdict.logic";
import type { AnyRuleInput } from "./rule-tree.logic";

export const inlineTrigger = "h-8 w-auto min-w-24 gap-1 text-sm";
export const inlineInput = "h-8 text-sm";

/** Props every labeled, validated control of a rule row takes. */
export interface ControlA11y {
  id: string;
  invalid: boolean;
  describedBy?: string;
  disabled?: boolean;
  onBlur: () => void;
  controlRef: (element: HTMLElement | null) => void;
}

/** The expected-value input, by operator and field kind (with the field's unit). */
export function RuleValueInput({
  rule,
  field,
  onChange,
  a11y,
}: {
  rule: AnyRuleInput;
  field: AssertableFieldDto | undefined;
  onChange: (value: AnyRuleInput["value"]) => void;
  a11y: ControlA11y;
}): React.ReactElement | null {
  const kind: ValueInputKind = valueInputKind({ field, operator: rule.operator, jsonPath: rule.jsonPath });
  const label = "Expected value";
  const typed = useTextDraft({
    value: rule.value ?? undefined,
    toText: valueToInputText,
    parse: (text) => valueFromInputText({ text, kind }),
    onValueChange: onChange,
  });
  switch (kind) {
    case "none": {
      return null;
    }
    case "enum":
    case "boolean": {
      const options: Array<[string, string]> =
        kind === "boolean"
          ? [
              ["true", "true"],
              ["false", "false"],
            ]
          : Object.entries(field?.enumLabels ?? {});
      const current = rule.value === undefined || rule.value === null ? undefined : String(rule.value);
      return (
        <Select
          value={current}
          onValueChange={(text) => onChange(valueFromInputText({ text, kind }))}
          disabled={a11y.disabled}
          onOpenChange={(open) => {
            if (!open) a11y.onBlur();
          }}
        >
          <SelectTrigger
            id={a11y.id}
            ref={a11y.controlRef}
            className={inlineTrigger}
            aria-label={label}
            aria-invalid={a11y.invalid || undefined}
            aria-describedby={a11y.describedBy}
          >
            <SelectValue placeholder="Pick a value" />
          </SelectTrigger>
          <SelectContent>
            {options.map(([value, text]) => (
              <SelectItem key={value} value={value}>
                {text}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    default: {
      const numeric = kind === "number";
      const unit = numeric && !rule.jsonPath?.trim() ? field?.unit : undefined;
      return (
        <span className="inline-flex items-center gap-1.5">
          <Input
            id={a11y.id}
            ref={a11y.controlRef}
            inputMode={numeric ? "decimal" : undefined}
            value={typed.text}
            onChange={(event) => typed.setText(event.target.value)}
            onBlur={() => {
              typed.settle();
              a11y.onBlur();
            }}
            disabled={a11y.disabled}
            placeholder={kind === "pattern" ? "pattern, e.g. ^ok" : numeric ? "number" : "value"}
            aria-label={label}
            aria-invalid={a11y.invalid || undefined}
            aria-describedby={a11y.describedBy}
            className={cn(inlineInput, numeric ? "w-24" : "w-40", kind === "pattern" && "font-mono")}
          />
          {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
        </span>
      );
    }
  }
}

/**
 * JSONPath input with autocomplete from the last test ("Seen in last test"):
 * an ARIA combobox with a listbox of the paths the sample held.
 */
export function JsonPathInput({
  value,
  onChange,
  suggestions,
  a11y,
}: {
  value: string;
  onChange: (value: string) => void;
  suggestions: ReadonlyArray<PathSuggestion>;
  a11y: ControlA11y;
}): React.ReactElement {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const filtered = open ? filterPathSuggestions({ suggestions, query: value }) : [];
  const expanded = filtered.length > 0;
  const choose = (path: string) => {
    onChange(path);
    setActive(-1);
    setOpen(false);
  };
  return (
    <span className="relative inline-flex">
      <Input
        id={a11y.id}
        ref={a11y.controlRef}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        aria-label="JSONPath"
        aria-invalid={a11y.invalid || undefined}
        aria-describedby={a11y.describedBy}
        disabled={a11y.disabled}
        value={value}
        placeholder="$ (whole value)"
        autoComplete="off"
        spellCheck={false}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
          a11y.onBlur();
        }}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(event) => {
          if (event.altKey) return;
          if (event.key === "ArrowDown" && filtered.length > 0) {
            event.preventDefault();
            setOpen(true);
            setActive((current) => (current + 1) % filtered.length);
          } else if (event.key === "ArrowUp" && filtered.length > 0) {
            event.preventDefault();
            setActive((current) => (current <= 0 ? filtered.length - 1 : current - 1));
          } else if (event.key === "Enter" && expanded && active >= 0) {
            event.preventDefault();
            choose(filtered[active]!.path);
          } else if (event.key === "Escape" && expanded) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }
        }}
        className={cn(inlineInput, "w-48 font-mono")}
      />
      {expanded && (
        <div className="absolute left-0 top-full z-30 mt-1 w-max min-w-full max-w-[28rem] rounded-md border border-border bg-popover py-1 text-popover-foreground shadow-float">
          <p className="px-2 pb-1 text-xs text-muted-foreground">Seen in last test</p>
          <ul id={listId} role="listbox" aria-label="Paths seen in last test" className="max-h-60 overflow-auto">
            {filtered.map((suggestion, index) => (
              <li
                key={suggestion.path}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(suggestion.path);
                }}
                className={cn(
                  "flex cursor-pointer items-baseline justify-between gap-3 px-2 py-1 text-xs",
                  index === active ? "bg-hover" : "hover:bg-hover",
                )}
              >
                <code className="font-mono text-foreground">{suggestion.path}</code>
                <span className="truncate text-muted-foreground">{suggestion.preview}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </span>
  );
}

const VERDICT_ICON: Record<RuleState, React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>> = {
  pass: CheckCircle2,
  fail: XCircle,
  skipped: MinusCircle,
  error: AlertTriangle,
};

const VERDICT_CLASS: Record<RuleState, string> = {
  pass: "text-status-up-text",
  fail: "text-status-down-text",
  skipped: "text-muted-foreground",
  error: "text-status-degraded-text",
};

/**
 * The live verdict of a rule or group against the last test: icon + word +
 * what the sample held ("Fails, got 503"), never color alone. Grayed with a
 * "stale" marker when the sample no longer matches the config.
 */
export function VerdictChip({
  verdict,
  stale,
}: {
  verdict: ItemVerdict;
  stale: boolean;
}): React.ReactElement {
  const Icon = verdict.neutral ? MinusCircle : VERDICT_ICON[verdict.state];
  return (
    <span
      className={cn(
        "inline-flex max-w-64 items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-xs",
        stale ? "border-dashed text-muted-foreground" : verdict.neutral ? "text-muted-foreground" : VERDICT_CLASS[verdict.state],
      )}
      title={verdict.message ?? verdict.detail}
      data-verdict={verdict.state}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {/* The comma belongs to the word: the flex gap would put a space before it ("Passes , got 200"). */}
      <span className="font-medium">
        {verdict.label}
        {verdict.detail ? "," : ""}
      </span>
      {verdict.detail && <span className="truncate text-muted-foreground">{verdict.detail}</span>}
      {stale && <span className="text-muted-foreground">(stale)</span>}
    </span>
  );
}
