import React from "react";
import {
  Input,
  Label,
  SegmentedControl,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Toggle,
} from "@checkstack/ui";
import { isPageMatcher, type CheckStep, type Matcher } from "@checkstack/healthcheck-browser-common";
import {
  MATCHER_GROUPS,
  MATCHER_LABELS,
  applyText,
  changeMatcher,
  describeSyntaxError,
  expectedKind,
  isPattern,
  textOfStep,
} from "../logic/check-edit.logic";
import { Field } from "./Field";
import { TargetEditor, type PickOnPage } from "./TargetEditor";

type View = "form" | "text";

const EXAMPLE = "expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()";

/** A step's expected value as the form edits it. */
const ExpectedField: React.FC<{
  idPrefix: string;
  step: CheckStep;
  onChange: (next: CheckStep) => void;
  disabled?: boolean;
}> = ({ idPrefix, step, onChange, disabled }) => {
  const kind = expectedKind({ matcher: step.matcher });
  if (kind === "none") return null;
  if (kind === "count") {
    return (
      <Field label="How many" htmlFor={`${idPrefix}-count`}>
        <Input
          id={`${idPrefix}-count`}
          type="number"
          min={0}
          disabled={disabled}
          value={typeof step.expected === "number" ? step.expected : ""}
          onChange={(event) => {
            const parsed = Number(event.target.value);
            onChange({ ...step, expected: Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0 });
          }}
        />
      </Field>
    );
  }
  const pattern = isPattern({ step });
  const text =
    typeof step.expected === "string"
      ? step.expected
      : typeof step.expected === "object"
        ? step.expected.regex
        : "";
  const flags = typeof step.expected === "object" ? (step.expected.flags ?? "") : "";
  const setText = (value: string, nextFlags: string) =>
    onChange({
      ...step,
      expected: pattern ? { regex: value, ...(nextFlags ? { flags: nextFlags } : {}) } : value,
    });
  return (
    <div className="space-y-2">
      <SegmentedControl<"text" | "pattern">
        ariaLabel="Compare as"
        size="sm"
        value={pattern ? "pattern" : "text"}
        onValueChange={(next) =>
          onChange({
            ...step,
            expected: next === "pattern" ? { regex: text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`) } : text,
          })
        }
        options={[
          { value: "text", label: "Text" },
          { value: "pattern", label: "Pattern" },
        ]}
      />
      <div className="grid gap-2 sm:grid-cols-[1fr_6rem]">
        <Field
          label={pattern ? "Regular expression" : "Text"}
          htmlFor={`${idPrefix}-expected`}
          hint={pattern ? "For example dashboard|overview. Written without slashes." : undefined}
        >
          <Input
            id={`${idPrefix}-expected`}
            value={text}
            disabled={disabled}
            className={pattern ? "font-mono" : undefined}
            onChange={(event) => setText(event.target.value, flags)}
          />
        </Field>
        {pattern && (
          <Field label="Flags" htmlFor={`${idPrefix}-flags`} hint="Such as i">
            <Input
              id={`${idPrefix}-flags`}
              value={flags}
              disabled={disabled}
              className="font-mono"
              onChange={(event) => setText(text, event.target.value)}
            />
          </Field>
        )}
      </div>
    </div>
  );
};

/**
 * The editor of a "Check" step. The Form view edits the matcher, element and
 * expected value; the Playwright view is ONE `expect(...)` line. The text is
 * parsed, never executed, and the two views always show the same step: a text
 * the parser cannot read keeps the last valid step and shows where it breaks.
 */
export const CheckStepEditor: React.FC<{
  idPrefix: string;
  step: CheckStep;
  onChange: (next: CheckStep) => void;
  pick?: PickOnPage;
  disabled?: boolean;
}> = ({ idPrefix, step, onChange, pick, disabled }) => {
  const [view, setView] = React.useState<View>("form");
  const printed = textOfStep({ step });
  const canText = "text" in printed;
  const [text, setText] = React.useState(() => ("text" in printed ? printed.text : ""));
  const [error, setError] = React.useState<string>();
  // Canonical text of the step the user's own typing produced, so the host
  // handing the same step back (even as a copy) never rewrites what is typed.
  const lastFromText = React.useRef<string>(undefined);

  // The step changed from the form (or from outside): show it as text again.
  React.useEffect(() => {
    const next = textOfStep({ step });
    if (!("text" in next) || next.text === lastFromText.current) return;
    setText(next.text);
    setError(undefined);
  }, [step]);

  const onText = (next: string) => {
    setText(next);
    const result = applyText({ step, text: next });
    if (result.ok) {
      const canonical = textOfStep({ step: result.step });
      lastFromText.current = "text" in canonical ? canonical.text : undefined;
      setError(undefined);
      onChange(result.step);
    } else {
      setError(describeSyntaxError({ error: result.error }));
    }
  };

  const pageCheck = isPageMatcher(step.matcher);
  return (
    <div className="space-y-3">
      <SegmentedControl<View>
        ariaLabel="Edit the check as"
        size="sm"
        value={view}
        onValueChange={setView}
        options={[
          { value: "form", label: "Form" },
          { value: "text", label: "Playwright", disabled: !canText, title: canText ? undefined : "This check cannot be written as an expect line" },
        ]}
      />
      {view === "text" ? (
        <div className="space-y-1.5">
          <Field
            label="Playwright expect line"
            htmlFor={`${idPrefix}-expect`}
            hint="Written as in a Playwright test. It is read, never run."
            {...(error ? { error } : {})}
          >
            <Input
              id={`${idPrefix}-expect`}
              value={text}
              disabled={disabled}
              invalid={error !== undefined}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              className="font-mono text-xs"
              placeholder={EXAMPLE}
              onChange={(event) => onText(event.target.value)}
            />
          </Field>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer select-none">What can I write?</summary>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              <li>
                Locators: <code>page.getByRole(...)</code>, <code>getByLabel</code>, <code>getByText</code>,{" "}
                <code>getByPlaceholder</code>, <code>getByTestId</code>, <code>locator(css)</code>, then{" "}
                <code>.first()</code>, <code>.nth(n)</code> or <code>.filter({"{ hasText }"})</code>
              </li>
              <li>
                Matchers: <code>toBeVisible</code>, <code>toBeHidden</code>, <code>toHaveText</code>,{" "}
                <code>toContainText</code>, <code>toHaveValue</code>, <code>toHaveCount</code>,{" "}
                <code>toBeEnabled</code>, <code>toBeDisabled</code>, <code>toBeChecked</code>, and{" "}
                <code>toHaveURL</code> or <code>toHaveTitle</code> on <code>page</code>; add <code>.not</code> to negate
              </li>
            </ul>
          </details>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label={pageCheck ? "Check the page" : "Check that the element"} htmlFor={`${idPrefix}-matcher`}>
              <Select
                value={step.matcher}
                disabled={disabled}
                onValueChange={(matcher) => onChange(changeMatcher({ step, matcher: matcher as Matcher }))}
              >
                <SelectTrigger id={`${idPrefix}-matcher`} aria-label="What to check">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MATCHER_GROUPS.map((group) => (
                    <SelectGroup key={group.label}>
                      <SelectLabel>{group.label}</SelectLabel>
                      {group.matchers.map((matcher) => (
                        <SelectItem key={matcher} value={matcher}>
                          {MATCHER_LABELS[matcher]}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Label className="flex items-center gap-2 pb-1 text-sm font-normal" htmlFor={`${idPrefix}-not`}>
              <Toggle
                id={`${idPrefix}-not`}
                checked={step.not === true}
                disabled={disabled}
                onCheckedChange={(checked) => {
                  const { not: _not, ...rest } = step;
                  onChange(checked ? { ...rest, not: true } : rest);
                }}
              />
              Not (the opposite)
            </Label>
          </div>
          {!pageCheck && step.target && (
            <TargetEditor
              idPrefix={`${idPrefix}-target`}
              target={step.target}
              disabled={disabled}
              {...(pick ? { pick } : {})}
              onChange={(target) => onChange({ ...step, target })}
            />
          )}
          <ExpectedField idPrefix={idPrefix} step={step} onChange={onChange} disabled={disabled} />
        </div>
      )}
    </div>
  );
};
