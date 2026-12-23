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
