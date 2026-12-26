import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FactList,
  Kbd,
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
      <FactList
        labelWidth="7rem"
        facts={HOME_SHORTCUT_HELP.map((shortcut) => ({
          key: shortcut.keys,
          label: <Kbd>{shortcut.keys}</Kbd>,
          value: <span className="text-muted-foreground">{shortcut.description}</span>,
        }))}
      />
    </DialogContent>
  </Dialog>
);
