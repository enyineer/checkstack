import * as React from "react";
import { Button, type ButtonProps } from "./Button";

export type CancelButtonProps = Omit<ButtonProps, "variant" | "asChild">;

/**
 * The one Cancel button: outlined, never borderless, so it reads as a button
 * next to the filled one. Says "Cancel" unless `children` say otherwise.
 * Inside a dialog footer use `DialogCancel`, which also closes the dialog.
 */
export const CancelButton = React.forwardRef<HTMLButtonElement, CancelButtonProps>(
  ({ children = "Cancel", ...props }, ref) => (
    <Button ref={ref} type="button" {...props} variant="secondary">
      {children}
    </Button>
  ),
);
CancelButton.displayName = "CancelButton";
