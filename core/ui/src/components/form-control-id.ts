import { createRegisteredContext } from "../utils/registered-context";
import * as React from "react";

/**
 * The id a labeled row (`FormRow`) gives its control when the caller did not
 * pass `htmlFor`. `Input` and `Textarea` adopt it when they have no `id` of
 * their own, so the row's label always names its text field.
 */
export const FormControlIdContext = createRegisteredContext<string | undefined>(
  "ui.FormControlIdContext",
);

/** The control's own id, else the id of the labeled row around it. */
export function useFormControlId(id: string | undefined): string | undefined {
  const rowId = React.useContext(FormControlIdContext);
  return id ?? rowId;
}

/**
 * The id of the control whose row shows an error. An `Input` or `Textarea` with
 * this id draws itself as invalid, so the red text always comes with a red
 * border. Matched by id: a second input in the row stays as it is.
 */
export const FormControlErrorContext = createRegisteredContext<string | undefined>(
  "ui.FormControlErrorContext",
);

/** Whether the labeled row around the control with this id shows an error. */
export function useFormControlInvalid(id: string | undefined): boolean {
  const failing = React.useContext(FormControlErrorContext);
  return id !== undefined && id === failing;
}
