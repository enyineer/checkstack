import React from "react";
import {
  Disclosure,
  DurationInput,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type TemplateCompletionProvider,
  TemplateValueInput,
  Toggle,
  Spinner,
} from "@checkstack/ui";
import {
  EXTRACT_SOURCES,
  type BrowserStep,
  type StepOfType,
  type Target,
} from "@checkstack/healthcheck-browser-common";
import { bindingOfFill, type SecretBinding } from "../logic/import-review.logic";
import { stepReference } from "../logic/step-issues.logic";
import { CheckStepEditor } from "./CheckStepEditor";
import { Field } from "./Field";
import { SecretBindRow } from "./SecretBindRow";
import { TargetEditor, type PickOnPage } from "./TargetEditor";

export interface StepPanelBodyProps {
  idPrefix: string;
  step: BrowserStep;
  onChange: (next: BrowserStep) => void;
  secretEnv: Readonly<Record<string, string>>;
  /** The binding of a sensitive fill changed (the host updates the step AND `secretEnv`). */
  onBind: (binding: SecretBinding) => void;
  /** Why the step cannot read its secret under this name (see `envNameProblem`). */
  checkEnvName?: (binding: SecretBinding) => string | undefined;
  secretNames: readonly string[];
  completion: TemplateCompletionProvider;
  pick?: PickOnPage;
  disabled?: boolean;
}

// The code editor (Monaco) is large: load it only when a script step opens.
const ScriptStepEditor = React.lazy(() =>
  import("./ScriptStepEditor").then((module) => ({ default: module.ScriptStepEditor })),
);

const KEY_HINT = "Examples: Enter, Tab, Escape, ArrowDown, Control+A.";

const DEFAULT_TARGET: Target = { role: "button" };

/** A target shown only when the step wants one ("Pick an element" toggle). */
const OptionalTarget: React.FC<{
  idPrefix: string;
  label: string;
  target: Target | undefined;
  onChange: (next: Target | undefined) => void;
  pick?: PickOnPage;
  disabled?: boolean;
}> = ({ idPrefix, label, target, onChange, pick, disabled }) => (
  <div className="space-y-2">
    <Label className="flex items-center gap-2 text-sm font-normal" htmlFor={`${idPrefix}-use-target`}>
      <Toggle
        id={`${idPrefix}-use-target`}
        checked={target !== undefined}
        disabled={disabled}
        onCheckedChange={(on) => onChange(on ? DEFAULT_TARGET : undefined)}
      />
      {label}
    </Label>
    {target && (
      <TargetEditor
        idPrefix={`${idPrefix}-target`}
        target={target}
        disabled={disabled}
        {...(pick ? { pick } : {})}
        onChange={onChange}
      />
    )}
  </div>
);

function numberOrUndefined({ text }: { text: string }): number | undefined {
  if (text.trim() === "") return undefined;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? Math.round(parsed) : undefined;
}

/** The "Advanced" part every step shares: name, timeout, retries. */
const AdvancedSection: React.FC<{
  idPrefix: string;
  step: BrowserStep;
  onChange: (next: BrowserStep) => void;
  disabled?: boolean;
}> = ({ idPrefix, step, onChange, disabled }) => {
  const set = <K extends "name" | "timeoutMs" | "retries">(key: K, value: BrowserStep[K] | undefined) => {
    const next = { ...step } as BrowserStep & Record<string, unknown>;
    if (value === undefined || value === "") delete next[key];
    else next[key] = value;
    onChange(next);
  };
  return (
    <Disclosure
      label="Advanced"
      summary={step.timeoutMs !== undefined || step.retries ? "timeout or retries set" : undefined}
    >
      <div className="grid gap-2 pt-2 sm:grid-cols-2">
        <Field label="Step id" htmlFor={`${idPrefix}-id`} hint="Later steps read this step's values as ${{ steps.<id>.<name> }}.">
          <Input
            id={`${idPrefix}-id`}
            value={step.id}
            disabled={disabled}
            className="font-mono"
            onChange={(event) => onChange({ ...step, id: event.target.value })}
          />
        </Field>
        <Field label="Display name" htmlFor={`${idPrefix}-name`} hint="Shown instead of the generated sentence.">
          <Input
            id={`${idPrefix}-name`}
            value={step.name ?? ""}
            disabled={disabled}
            onChange={(event) => set("name", event.target.value)}
          />
        </Field>
        <Field label="Timeout" htmlFor={`${idPrefix}-timeout`} hint="Leave empty to use the check's step timeout.">
          <DurationInput
            id={`${idPrefix}-timeout`}
            storedAs="ms"
            value={step.timeoutMs ?? null}
            disabled={disabled}
            min="100ms"
            max="5min"
            presets={["5s", "10s", "30s", "1min"]}
            unitAriaLabel="Timeout unit"
            onValueChange={(timeoutMs) => set("timeoutMs", timeoutMs ?? undefined)}
          />
        </Field>
        <Field label="Retries" htmlFor={`${idPrefix}-retries`} hint="How often this step runs again before it fails (0 to 3).">
          <Input
            id={`${idPrefix}-retries`}
            type="number"
            min={0}
            max={3}
            disabled={disabled}
            value={step.retries ?? ""}
            onChange={(event) => set("retries", numberOrUndefined({ text: event.target.value }))}
          />
        </Field>
      </div>
    </Disclosure>
  );
};

/** The editor of one step, by type. */
export const StepPanelBody: React.FC<StepPanelBodyProps> = ({
  idPrefix,
  step,
  onChange,
  secretEnv,
  onBind,
  checkEnvName,
  secretNames,
  completion,
  pick,
  disabled,
}) => {
  const targetProps = (target: Target, next: (target: Target) => void) => (
    <TargetEditor
      idPrefix={`${idPrefix}-target`}
      target={target}
      disabled={disabled}
      {...(pick ? { pick } : {})}
      onChange={next}
    />
  );
  let body: React.ReactNode;
  switch (step.type) {
    case "goto": {
      const goto: StepOfType<"goto"> = step;
      body = (
        <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
          <Field label="URL" htmlFor={`${idPrefix}-url`} hint="An http or https address. {{ environment.* }} values work.">
            <TemplateValueInput
              id={`${idPrefix}-url`}
              value={goto.url}
              disabled={disabled}
              completionProvider={completion}
              onValueChange={(url) => onChange({ ...goto, url })}
            />
          </Field>
          <Field label="Done when" htmlFor={`${idPrefix}-wait`}>
            <Select
              value={goto.waitUntil ?? "load"}
              disabled={disabled}
              onValueChange={(waitUntil) =>
                onChange({ ...goto, waitUntil: waitUntil as NonNullable<typeof goto.waitUntil> })
              }
            >
              <SelectTrigger id={`${idPrefix}-wait`} aria-label="Done when">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="load">The page has loaded</SelectItem>
                <SelectItem value="domcontentloaded">The HTML is ready</SelectItem>
                <SelectItem value="commit">The server answered</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      );
      break;
    }
    case "click": {
      const click: StepOfType<"click"> = step;
      body = (
        <div className="space-y-3">
          {targetProps(click.target, (target) => onChange({ ...click, target }))}
          <Field label="Mouse button" htmlFor={`${idPrefix}-button`}>
            <Select
              value={click.button ?? "left"}
              disabled={disabled}
              onValueChange={(button) => {
                const { button: _drop, ...rest } = click;
                onChange(button === "left" ? rest : { ...rest, button: button as "right" | "middle" });
              }}
            >
              <SelectTrigger id={`${idPrefix}-button`} className="sm:w-48" aria-label="Mouse button">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="left">Left</SelectItem>
                <SelectItem value="right">Right</SelectItem>
                <SelectItem value="middle">Middle</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      );
      break;
    }
    case "dblclick":
    case "hover": {
      const withTarget: StepOfType<"dblclick" | "hover"> = step;
      body = targetProps(withTarget.target, (target) => onChange({ ...withTarget, target }));
      break;
    }
    case "fill": {
      const fill: StepOfType<"fill"> = step;
      const sensitive = fill.sensitive === true;
      const binding = bindingOfFill({ value: fill.value, secretEnv });
      body = (
        <div className="space-y-3">
          {targetProps(fill.target, (target) => onChange({ ...fill, target }))}
          <Label className="flex items-center gap-2 text-sm font-normal" htmlFor={`${idPrefix}-sensitive`}>
            <Toggle
              id={`${idPrefix}-sensitive`}
              checked={sensitive}
              disabled={disabled}
              onCheckedChange={(on) => {
                const { sensitive: _drop, ...rest } = fill;
                onChange(on ? { ...rest, value: "", sensitive: true } : { ...rest, value: "" });
              }}
            />
            This is a password or token (use a secret)
          </Label>
          {sensitive ? (
            <SecretBindRow
              idPrefix={`${idPrefix}-secret`}
              binding={binding}
              secretNames={secretNames}
              disabled={disabled}
              onChange={onBind}
              {...(checkEnvName ? { checkName: (envName) => checkEnvName({ ...binding, envName }) } : {})}
              {...(binding.secretName === ""
                ? { error: "Bind this field to a secret before you save." }
                : {})}
            />
          ) : (
            <Field label="Text to type" htmlFor={`${idPrefix}-value`} hint="Values of earlier steps work: ${{ steps.<id>.<name> }}.">
              <TemplateValueInput
                id={`${idPrefix}-value`}
                value={fill.value}
                disabled={disabled}
                completionProvider={completion}
                onValueChange={(value) => onChange({ ...fill, value })}
              />
            </Field>
          )}
        </div>
      );
      break;
    }
    case "select": {
      const choose: StepOfType<"select"> = step;
      body = (
        <div className="space-y-3">
          {targetProps(choose.target, (target) => onChange({ ...choose, target }))}
          <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
            <Field label="Option" htmlFor={`${idPrefix}-option`}>
              <TemplateValueInput
                id={`${idPrefix}-option`}
                value={choose.value}
                disabled={disabled}
                completionProvider={completion}
                onValueChange={(value) => onChange({ ...choose, value })}
              />
            </Field>
            <Field label="Option given as" htmlFor={`${idPrefix}-by`}>
              <Select
                value={choose.by ?? "value"}
                disabled={disabled}
                onValueChange={(by) => onChange({ ...choose, by: by as NonNullable<typeof choose.by> })}
              >
                <SelectTrigger id={`${idPrefix}-by`} aria-label="Option given as">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="value">Value</SelectItem>
                  <SelectItem value="label">Visible text</SelectItem>
                  <SelectItem value="index">Position (from 0)</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        </div>
      );
      break;
    }
    case "setChecked": {
      const setChecked: StepOfType<"setChecked"> = step;
      body = (
        <div className="space-y-3">
          {targetProps(setChecked.target, (target) => onChange({ ...setChecked, target }))}
          <Label className="flex items-center gap-2 text-sm font-normal" htmlFor={`${idPrefix}-checked`}>
            <Toggle
              id={`${idPrefix}-checked`}
              checked={setChecked.checked}
              disabled={disabled}
              onCheckedChange={(checked) => onChange({ ...setChecked, checked })}
            />
            The box ends up checked
          </Label>
        </div>
      );
      break;
    }
    case "press": {
      const press: StepOfType<"press"> = step;
      body = (
        <div className="space-y-3">
          <Field label="Key" htmlFor={`${idPrefix}-key`} hint={KEY_HINT}>
            <Input
              id={`${idPrefix}-key`}
              value={press.key}
              disabled={disabled}
              className="font-mono sm:w-64"
              onChange={(event) => onChange({ ...press, key: event.target.value })}
            />
          </Field>
          <OptionalTarget
            idPrefix={idPrefix}
            label="Press it on a specific element"
            target={press.target}
            disabled={disabled}
            {...(pick ? { pick } : {})}
            onChange={(target) => {
              const { target: _drop, ...rest } = press;
              onChange(target ? { ...rest, target } : rest);
            }}
          />
        </div>
      );
      break;
    }
    case "waitFor": {
      const waitFor: StepOfType<"waitFor"> = step;
      body = (
        <div className="space-y-3">
          {targetProps(waitFor.target, (target) => onChange({ ...waitFor, target }))}
          <Field label="Wait until it is" htmlFor={`${idPrefix}-state`}>
            <Select
              value={waitFor.state}
              disabled={disabled}
              onValueChange={(state) => onChange({ ...waitFor, state: state as typeof waitFor.state })}
            >
              <SelectTrigger id={`${idPrefix}-state`} className="sm:w-56" aria-label="Wait until it is">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="visible">Visible</SelectItem>
                <SelectItem value="hidden">Hidden</SelectItem>
                <SelectItem value="attached">Added to the page</SelectItem>
                <SelectItem value="detached">Removed from the page</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      );
      break;
    }
    case "check": {
      body = (
        <CheckStepEditor
          idPrefix={`${idPrefix}-check`}
          step={step}
          disabled={disabled}
          {...(pick ? { pick } : {})}
          onChange={onChange}
        />
      );
      break;
    }
    case "extract": {
      const extract: StepOfType<"extract"> = step;
      const pageSource = extract.from === "url" || extract.from === "title";
      body = (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Read" htmlFor={`${idPrefix}-from`}>
              <Select
                value={extract.from}
                disabled={disabled}
                onValueChange={(from) => {
                  const next = from as typeof extract.from;
                  const page = next === "url" || next === "title";
                  const { target: _t, attribute: _a, ...rest } = extract;
                  onChange({
                    ...rest,
                    from: next,
                    ...(page ? {} : { target: extract.target ?? DEFAULT_TARGET }),
                    ...(next === "attribute" ? { attribute: extract.attribute ?? "href" } : {}),
                  });
                }}
              >
                <SelectTrigger id={`${idPrefix}-from`} aria-label="Read">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXTRACT_SOURCES.map((source) => (
                    <SelectItem key={source} value={source}>
                      {{
                        text: "The text of an element",
                        value: "The value of a field",
                        attribute: "An attribute of an element",
                        count: "How many elements match",
                        url: "The page URL",
                        title: "The page title",
                      }[source]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Save as" htmlFor={`${idPrefix}-variable`} hint={`Read it later as ${stepReference({ stepId: extract.id, variable: extract.variable ?? "value" })}`}>
              <Input
                id={`${idPrefix}-variable`}
                value={extract.variable ?? ""}
                placeholder="value"
                disabled={disabled}
                className="font-mono"
                onChange={(event) => {
                  const { variable: _v, ...rest } = extract;
                  onChange(event.target.value ? { ...rest, variable: event.target.value } : rest);
                }}
              />
            </Field>
          </div>
          {extract.from === "attribute" && (
            <Field label="Attribute" htmlFor={`${idPrefix}-attribute`}>
              <Input
                id={`${idPrefix}-attribute`}
                value={extract.attribute ?? ""}
                disabled={disabled}
                className="font-mono sm:w-64"
                onChange={(event) => onChange({ ...extract, attribute: event.target.value })}
              />
            </Field>
          )}
          {!pageSource && extract.target && targetProps(extract.target, (target) => onChange({ ...extract, target }))}
        </div>
      );
      break;
    }
    case "screenshot": {
      const shot: StepOfType<"screenshot"> = step;
      body = (
        <div className="space-y-3">
          <Label className="flex items-center gap-2 text-sm font-normal" htmlFor={`${idPrefix}-full`}>
            <Toggle
              id={`${idPrefix}-full`}
              checked={shot.fullPage === true}
              disabled={disabled}
              onCheckedChange={(on) => {
                const { fullPage: _drop, ...rest } = shot;
                onChange(on ? { ...rest, fullPage: true } : rest);
              }}
            />
            Capture the whole page, not just the visible part
          </Label>
          <OptionalTarget
            idPrefix={idPrefix}
            label="Capture one element only"
            target={shot.target}
            disabled={disabled}
            {...(pick ? { pick } : {})}
            onChange={(target) => {
              const { target: _drop, ...rest } = shot;
              onChange(target ? { ...rest, target } : rest);
            }}
          />
        </div>
      );
      break;
    }
    case "script": {
      const script: StepOfType<"script"> = step;
      body = (
        <React.Suspense fallback={<Spinner label="Loading the code editor..." />}>
          <ScriptStepEditor
            id={`${idPrefix}-code`}
            code={script.code}
            disabled={disabled}
            secretNames={Object.keys(secretEnv)}
            onChange={(code) => onChange({ ...script, code })}
          />
        </React.Suspense>
      );
      break;
    }
  }
  return (
    <div className="space-y-3" data-testid={`step-panel-${step.type}`}>
      {body}
      <AdvancedSection idPrefix={idPrefix} step={step} onChange={onChange} disabled={disabled} />
    </div>
  );
};
