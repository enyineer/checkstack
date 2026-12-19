import React from "react";
import {
  Button,
  Checkbox,
  Disclosure,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { describeLocator, type Locator, type LocatorStrategy, type Target } from "@checkstack/healthcheck-browser-common";
import { ArrowDown, ArrowUp, Crosshair, Plus, Trash } from "lucide-react";
import {
  COMMON_ROLES,
  FIND_BY_OPTIONS,
  activeStrategy,
  addFallback,
  joinTarget,
  moveFallback,
  promoteFallback,
  setNarrowing,
  setStrategyValue,
  splitTarget,
  strategyValue,
  supportsExact,
  switchStrategy,
} from "../logic/locator-edit.logic";
import { Field } from "./Field";

export interface PickOnPage {
  /** Whether the picker can run (a previous step exists and Test now is possible). */
  available: boolean;
  /** Why it cannot (shown as the button's tooltip). */
  reason?: string;
  onPick: () => void;
}

/** One locator as a small form: "Find by", its text(s), exact match, narrowing. */
const LocatorForm: React.FC<{
  idPrefix: string;
  locator: Locator;
  onChange: (next: Locator) => void;
  disabled?: boolean;
  compact?: boolean;
}> = ({ idPrefix, locator, onChange, disabled, compact }) => {
  const strategy = activeStrategy({ locator });
  const value = strategyValue({ locator, strategy });
  const roleChoices = locator.role && !(COMMON_ROLES as readonly string[]).includes(locator.role)
    ? [locator.role, ...COMMON_ROLES]
    : COMMON_ROLES;
  const requiredEmpty = strategy !== "role" && value.length === 0;
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-[11rem_1fr]">
        <Field label="Find by" htmlFor={`${idPrefix}-by`}>
          <Select
            value={strategy}
            disabled={disabled}
            onValueChange={(next) => onChange(switchStrategy({ locator, to: next as LocatorStrategy }))}
          >
            <SelectTrigger id={`${idPrefix}-by`} aria-label="Find by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FIND_BY_OPTIONS.filter((option) => option.advanced !== true).map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
              {FIND_BY_OPTIONS.filter((option) => option.advanced === true).map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label} (advanced)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {strategy === "role" ? (
          <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
            <Field label="Role" htmlFor={`${idPrefix}-role`}>
              <Select
                value={locator.role ?? "button"}
                disabled={disabled}
                onValueChange={(role) => onChange({ ...locator, role })}
              >
                <SelectTrigger id={`${idPrefix}-role`} aria-label="Role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roleChoices.map((role) => (
                    <SelectItem key={role} value={role}>
                      {role}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Accessible name" htmlFor={`${idPrefix}-name`} hint={compact ? undefined : "The text a screen reader announces, for example the button label."}>
              <Input
                id={`${idPrefix}-name`}
                value={value}
                disabled={disabled}
                placeholder="Sign in"
                onChange={(event) => onChange(setStrategyValue({ locator, strategy, value: event.target.value }))}
              />
            </Field>
          </div>
        ) : (
          <Field
            label={FIND_BY_OPTIONS.find((option) => option.value === strategy)?.label ?? "Value"}
            htmlFor={`${idPrefix}-value`}
            {...(requiredEmpty ? { error: "Enter a value to find the element by." } : {})}
          >
            <Input
              id={`${idPrefix}-value`}
              value={value}
              disabled={disabled}
              invalid={requiredEmpty}
              className={strategy === "css" || strategy === "xpath" || strategy === "testId" ? "font-mono" : undefined}
              onChange={(event) => onChange(setStrategyValue({ locator, strategy, value: event.target.value }))}
            />
          </Field>
        )}
      </div>
      {supportsExact({ strategy }) && (
        <Label className="flex items-center gap-2 text-sm font-normal">
          <Checkbox
            checked={locator.exact === true}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(setNarrowing({ locator, field: "exact", value: checked }))}
          />
          Match the whole text exactly
        </Label>
      )}
      {!compact && (
        <Disclosure label="Narrow the match" summary={locator.nth !== undefined || locator.hasText ? "set" : undefined}>
          <div className="grid gap-2 pt-2 sm:grid-cols-2">
            <Field label="Pick the nth match" htmlFor={`${idPrefix}-nth`} hint="Counted from 1. Leave empty to use the only match. Use -1 for the last.">
              <Input
                id={`${idPrefix}-nth`}
                type="number"
                disabled={disabled}
                value={locator.nth === undefined ? "" : locator.nth === -1 ? -1 : locator.nth + 1}
                onChange={(event) => {
                  const raw = event.target.value;
                  const parsed = Number(raw);
                  onChange(
                    setNarrowing({
                      locator,
                      field: "nth",
                      value: raw === "" || !Number.isFinite(parsed) || parsed === 0 ? undefined : parsed === -1 ? -1 : parsed - 1,
                    }),
                  );
                }}
              />
            </Field>
            <Field label="Only elements containing the text" htmlFor={`${idPrefix}-has`}>
              <Input
                id={`${idPrefix}-has`}
                value={locator.hasText ?? ""}
                disabled={disabled}
                onChange={(event) => onChange(setNarrowing({ locator, field: "hasText", value: event.target.value }))}
              />
            </Field>
          </div>
        </Disclosure>
      )}
    </div>
  );
};

/**
 * Edits the element a step acts on: a small form (role and name, label, text,
 * test ID, placeholder; CSS and XPath marked advanced) and the ordered fallback
 * chain tried when the first locator finds nothing. "Pick on page" fills the
 * target from a test screenshot.
 */
export const TargetEditor: React.FC<{
  idPrefix: string;
  target: Target;
  onChange: (next: Target) => void;
  pick?: PickOnPage;
  disabled?: boolean;
}> = ({ idPrefix, target, onChange, pick, disabled }) => {
  const { primary, fallbacks } = splitTarget({ target });
  return (
    <div className="space-y-3 rounded-md border border-border bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-medium" data-testid="target-summary">
          {describeLocator({ locator: primary })}
        </p>
        {pick && (
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled || !pick.available}
            title={pick.available ? "Run the steps before this one and click the element on the screenshot" : pick.reason}
            onClick={pick.onPick}
          >
            <Crosshair className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Pick on page
          </Button>
        )}
      </div>
      <LocatorForm
        idPrefix={`${idPrefix}-primary`}
        locator={primary}
        disabled={disabled}
        onChange={(next) => onChange(joinTarget({ primary: next, fallbacks }))}
      />
      <Disclosure
        label="Fallbacks"
        summary={fallbacks.length === 0 ? "none" : `${fallbacks.length} tried in order if the first finds nothing`}
        defaultOpen={fallbacks.length > 0}
      >
        <div className="space-y-2 pt-2">
          {fallbacks.length === 0 && (
            <p className="text-xs text-muted-foreground">
              A fallback is another way to find the same element. If the page changes and the first locator stops
              matching, the next one keeps the check running and the run reports it.
            </p>
          )}
          <ol className="space-y-2">
            {fallbacks.map((fallback, index) => (
              <li key={index} className="rounded-md border border-border bg-card p-2" data-testid="fallback">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-xs font-medium">
                    {index + 1}. {describeLocator({ locator: fallback })}
                  </span>
                  <span className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      aria-label={`Move fallback ${index + 1} up`}
                      disabled={disabled || index === 0}
                      onClick={() => onChange(joinTarget({ primary, fallbacks: moveFallback({ fallbacks, index, direction: -1 }) }))}
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      aria-label={`Move fallback ${index + 1} down`}
                      disabled={disabled || index === fallbacks.length - 1}
                      onClick={() => onChange(joinTarget({ primary, fallbacks: moveFallback({ fallbacks, index, direction: 1 }) }))}
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                    <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(promoteFallback({ target, index }))}>
                      Make first
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      aria-label={`Remove fallback ${index + 1}`}
                      disabled={disabled}
                      onClick={() => onChange(joinTarget({ primary, fallbacks: fallbacks.filter((_, i) => i !== index) }))}
                    >
                      <Trash className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  </span>
                </div>
                <LocatorForm
                  idPrefix={`${idPrefix}-fb${index}`}
                  locator={fallback}
                  compact
                  disabled={disabled}
                  onChange={(next) =>
                    onChange(joinTarget({ primary, fallbacks: fallbacks.map((candidate, i) => (i === index ? next : candidate)) }))
                  }
                />
              </li>
            ))}
          </ol>
          {fallbacks.length < 8 && (
            <Button
              variant="secondary"
              size="sm"
              disabled={disabled}
              onClick={() => onChange(addFallback({ target, locator: { css: "" } }))}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Add a fallback
            </Button>
          )}
        </div>
      </Disclosure>
    </div>
  );
};
