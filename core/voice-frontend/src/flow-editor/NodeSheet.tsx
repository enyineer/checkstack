import React from "react";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@checkstack/ui";

/**
 * The phone's node editor: the inspector in a sheet that rises from the
 * bottom (a drawer from the right would cover the whole outline).
 */
export function NodeSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="bottom" size="full" data-testid="node-sheet">
        <SheetHeader className="p-4 pb-3 pr-12">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>
            Your changes are kept as you type. Close this, then save the call
            flow.
          </SheetDescription>
        </SheetHeader>
        <SheetBody className="p-4">{children}</SheetBody>
      </SheetContent>
    </Sheet>
  );
}
