import React from "react";
import { cn, FormRow } from "@checkstack/ui";

/** A labelled control of the step editor (dense label, optional hint and error). */
export const Field: React.FC<{
  label: string;
  htmlFor?: string;
  hint?: React.ReactNode;
  error?: string;
  className?: string;
  children: React.ReactNode;
}> = ({ label, htmlFor, hint, error, className, children }) => (
  <FormRow
    label={label}
    size="sm"
    className={cn("min-w-0", className)}
    {...(htmlFor ? { htmlFor } : {})}
    {...(hint ? { hint } : {})}
    {...(error ? { error } : {})}
  >
    {children}
  </FormRow>
);
