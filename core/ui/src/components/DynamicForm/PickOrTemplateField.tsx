import React from "react";
import { Braces, List } from "lucide-react";
import { LabelWithHelp } from "../../index";
import {
  TemplateValueInput,
  type TemplateCompletionProvider,
} from "../TemplateValueInput";
import { DynamicOptionsField } from "./DynamicOptionsField";
import { pickOrTemplateMode } from "./pickOrTemplate.logic";
import type { DynamicOptionsFieldProps } from "./types";
import { getCleanDescription } from "./utils";

export interface PickOrTemplateFieldProps
  extends Omit<DynamicOptionsFieldProps, "hideHeader" | "onOptionsLoaded"> {
  /** Autocomplete for the template input (the automation editor's scope). */
  templateCompletionProvider: TemplateCompletionProvider;
}

/**
 * A resolver-backed field that can ALSO hold a template - for configs whose
 * values are rendered at run time (automations). Shows a picker by default
 * (choose a system / incident / user by name) and a `{{ }}` template input
 * when the value is a template (e.g. `{{ trigger.payload.systemId }}`), is not
 * one of the options (a deleted entity, a manual id), or the options could
 * not be loaded (e.g. no permission to list them). The operator can switch
 * either way; the saved value is always the plain string, so nothing about
 * the stored config changes.
 */
export const PickOrTemplateField: React.FC<PickOrTemplateFieldProps> = (
  props,
) => {
  const { id, label, description, help, isRequired, value, onChange } = props;
  const valueString = value === undefined || value === null ? "" : String(value);
  const [manual, setManual] = React.useState<boolean | undefined>();
  const [loadError, setLoadError] = React.useState<string | undefined>();
  const [loadedOptions, setLoadedOptions] = React.useState<
    ReadonlyArray<{ value: string }> | undefined
  >();

  const mode = pickOrTemplateMode({
    value: valueString,
    options: loadedOptions,
    loadError,
    userChoice: manual,
  });
  const cleanDesc = getCleanDescription(description ?? "");

  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <LabelWithHelp
            htmlFor={id}
            required={isRequired}
            help={help}
            subject={label}
          >
            {label}
          </LabelWithHelp>
          {cleanDesc && (
            <p className="text-sm text-muted-foreground mt-0.5">{cleanDesc}</p>
          )}
        </div>
        {!loadError && (
          <button
            type="button"
            onClick={() => setManual(mode === "pick")}
            className="inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            data-testid="pick-or-template-toggle"
          >
            {mode === "pick" ? (
              <>
                <Braces className="h-3 w-3" /> Use a template
              </>
            ) : (
              <>
                <List className="h-3 w-3" /> Pick from list
              </>
            )}
          </button>
        )}
      </div>
      {/* Keep the picker mounted (hidden) in template mode so its options
          stay loaded - that is what lets the mode follow the value. */}
      <div className={mode === "pick" ? undefined : "hidden"}>
        <DynamicOptionsField
          {...props}
          hideHeader
          onOptionsLoaded={({ options, error }) => {
            setLoadedOptions(options);
            setLoadError(error);
          }}
        />
      </div>
      {mode === "template" && (
        <>
          <TemplateValueInput
            id={id}
            value={valueString}
            onChange={(next) => onChange(next === "" ? undefined : next)}
            placeholder="{{ trigger.payload.… }} or an id"
            completionProvider={props.templateCompletionProvider}
          />
          {loadError && (
            <p className="text-xs text-muted-foreground">
              The list could not be loaded ({loadError}). Enter an id or a
              template.
            </p>
          )}
        </>
      )}
    </div>
  );
};
