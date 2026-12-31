import React from "react";
import { Braces, List } from "lucide-react";
import { cn, focusRing, touchTargetHeight } from "../../utils";
import { FormRow } from "../FormRow";
import {
  TemplateValueInput,
  type TemplateCompletionProvider,
} from "../TemplateValueInput";
import { QueryErrorState } from "../QueryErrorState";
import { DynamicOptionsField } from "./DynamicOptionsField";
import { pickOrTemplateMode } from "./pickOrTemplate.logic";
import type { DynamicOptionsFieldProps, OptionsFailure } from "./types";
import type { FieldRow } from "./fieldRow.logic";

export interface PickOrTemplateFieldProps
  extends Omit<DynamicOptionsFieldProps, "onOptionsLoaded"> {
  /** The label line, help and error of the field. */
  row: FieldRow;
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
  const { row, ...picker } = props;
  const { id, value, onChange } = picker;
  const valueString = value === undefined || value === null ? "" : String(value);
  const [manual, setManual] = React.useState<boolean | undefined>();
  const [failure, setFailure] = React.useState<OptionsFailure | undefined>();
  const [loadedOptions, setLoadedOptions] = React.useState<
    ReadonlyArray<{ value: string }> | undefined
  >();

  const mode = pickOrTemplateMode({
    value: valueString,
    options: loadedOptions,
    loadFailed: failure !== undefined,
    userChoice: manual,
  });

  return (
    <FormRow
      {...row}
      htmlFor={id}
      action={
        failure ? undefined : (
          <button
            type="button"
            onClick={() => setManual(mode === "pick")}
            className={cn(
              focusRing,
              touchTargetHeight,
              "inline-flex h-5 shrink-0 items-center gap-1 rounded-sm px-1.5 text-xs text-muted-foreground hover:bg-hover hover:text-foreground",
            )}
            data-testid="pick-or-template-toggle"
          >
            {mode === "pick" ? (
              <>
                <Braces className="h-3 w-3" aria-hidden /> Use a template
              </>
            ) : (
              <>
                <List className="h-3 w-3" aria-hidden /> Pick from list
              </>
            )}
          </button>
        )
      }
    >
      {/* Keep the picker mounted (hidden) in template mode so its options
          stay loaded - that is what lets the mode follow the value. */}
      <div className={mode === "pick" ? undefined : "hidden"}>
        <DynamicOptionsField
          {...picker}
          allowsUnlisted
          id={mode === "pick" ? id : `${id}-list`}
          onOptionsLoaded={({ options, failure: next }) => {
            setLoadedOptions(options);
            setFailure(next);
          }}
        />
      </div>
      {mode === "template" && (
        <>
          <TemplateValueInput
            id={id}
            value={valueString}
            onValueChange={(next) => onChange(next === "" ? undefined : next)}
            placeholder="{{ trigger.payload.… }} or an id"
            completionProvider={props.templateCompletionProvider}
            invalid={props.invalid}
            ariaDescribedBy={props.errorId}
          />
          {failure && (
            <QueryErrorState
              compact
              className="mt-1 text-xs"
              error={failure.error}
              resource="the list"
              hint="Enter an id or a template."
              onRetry={failure.retry}
            />
          )}
        </>
      )}
    </FormRow>
  );
};
