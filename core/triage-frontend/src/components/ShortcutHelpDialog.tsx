import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@checkstack/ui";
import { HOME_SHORTCUT_HELP } from "../logic/keyboard.logic";

/** The keyboard shortcuts of Home's table (opened with `?`). */
export const ShortcutHelpDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
}> = ({ open, onOpenChange }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-sm">
      <DialogHeader>
        <DialogTitle>Keyboard shortcuts</DialogTitle>
        <DialogDescription>
          On Home, with focus outside a text field.
        </DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-[7rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 text-sm">
        {HOME_SHORTCUT_HELP.map((shortcut) => (
          <React.Fragment key={shortcut.keys}>
            <dt>
              <kbd className="rounded border border-border bg-surface-inset px-1.5 py-0.5 font-mono text-xs">
                {shortcut.keys}
              </kbd>
            </dt>
            <dd className="text-muted-foreground">{shortcut.description}</dd>
          </React.Fragment>
        ))}
      </dl>
    </DialogContent>
  </Dialog>
);
