import * as React from "react";
import { Button } from "./Button";

export interface SaveChangesButtonProps {
  /**
   * Something differs from what is stored. Compare the fields with the stored
   * values, never pass a constant: this is what turns the button on.
   */
  dirty: boolean;
  /** The save is running. */
  pending?: boolean;
  /** Save. Leave it out inside a `<form>`: the button then submits it. */
  onSave?: () => void;
  /** `sm` for a form inside a row or a card. */
  size?: "sm" | "md";
}

/**
 * The save button of an edit dialog or an edit form in a row: "Save changes",
 * off and reading "No changes" until something changed, like every editor and
 * settings page. A form that creates something uses a plain `Button` ("Create
 * team").
 */
export function SaveChangesButton({
  dirty,
  pending = false,
  onSave,
  size = "md",
}: SaveChangesButtonProps): React.ReactElement {
  return (
    <Button
      type={onSave ? "button" : "submit"}
      size={size}
      onClick={onSave}
      disabled={pending || !dirty}
    >
      {pending ? "Saving..." : dirty ? "Save changes" : "No changes"}
    </Button>
  );
}
