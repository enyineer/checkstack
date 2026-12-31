import * as React from "react";
import { cn } from "../utils";
import { useShellBottomBar } from "../shell-scroll";
import { Button } from "./Button";

export interface SettingsSaveBarProps {
  /** Something differs from what is stored. Save stays off until then. */
  dirty: boolean;
  /** The save is running. */
  pending?: boolean;
  /** Save. Leave it out inside a `<form>`: the button then submits it. */
  onSave?: () => void;
  /** Go back to what is stored; offered while there are changes. */
  onDiscard?: () => void;
  /** Why it cannot be saved now ("Fill in the server address"). Turns Save off. */
  blockedReason?: string;
  /**
   * There is nothing stored yet, so the values on screen can be saved as they
   * are.
   */
  allowUnchanged?: boolean;
  /** Further buttons of the same form ("Test connection"), before Save. */
  children?: React.ReactNode;
  /** Keep the bar at the bottom of the screen, for a long page. */
  sticky?: boolean;
  className?: string;
}

/**
 * The one end of a settings form: "Save changes" on the right, full width on a
 * phone, off and reading "No changes" until something changed. `SettingsForm`
 * and `SchemaForm` bring it; use it yourself under a form of your own. There is
 * no label to choose, so every settings page saves the same way.
 */
export function SettingsSaveBar({
  dirty,
  pending = false,
  onSave,
  onDiscard,
  blockedReason,
  allowUnchanged = false,
  children,
  sticky = false,
  className,
}: SettingsSaveBarProps): React.ReactElement {
  const pinnedBarRef = useShellBottomBar();
  const nothingToSave = !dirty && !allowUnchanged;
  const note = blockedReason ?? (dirty ? "Unsaved changes" : undefined);
  return (
    <div
      ref={sticky ? pinnedBarRef : undefined}
      className={cn(
        "flex flex-col gap-2 border-t border-border py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-3",
        sticky && "sticky bottom-0 z-10",
        className,
      )}
    >
      {note && <span className="min-w-0 text-sm text-muted-foreground">{note}</span>}
      {children}
      {dirty && onDiscard && (
        <Button type="button" variant="ghost" onClick={onDiscard} disabled={pending}>
          Discard changes
        </Button>
      )}
      <Button
        type={onSave ? "button" : "submit"}
        onClick={onSave}
        disabled={pending || nothingToSave || blockedReason !== undefined}
      >
        {pending ? "Saving..." : nothingToSave ? "No changes" : "Save changes"}
      </Button>
    </div>
  );
}
