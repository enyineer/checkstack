import * as React from "react";
import { Button } from "./Button";
import { CodeBlock } from "./CodeBlock";
import { useConfirm } from "./ConfirmProvider";
import { CopyableValue } from "./CopyableValue";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./Dialog";
import { Label } from "./Label";

export interface ShownOnceDialogProps {
  open: boolean;
  /** Called with `false` when the user saved the value, or chose to close without it. Forget the value here. */
  onOpenChange: (open: boolean) => void;
  /** What it is, in lower case: "token", "secret", "wall link". Title: "Copy your token now". */
  noun: string;
  /** The value. It exists only in this dialog. */
  value: string;
  /** One sentence on where to use it: "Set it on the satellite, then start it." */
  hint?: React.ReactNode;
  /** Values that belong to it and are not secret: a client id, a name. */
  details?: ReadonlyArray<{ label: string; value: string }>;
  /**
   * A ready-made command or config that holds the value. Copying it counts as
   * copying the value. `note` stands under it: why it looks the way it does.
   */
  command?: { label: string; code: string; note?: React.ReactNode };
  /**
   * Anything else, between the values and the command: a choice that changes the
   * command, or tabs of snippets. Pass a function to get `markCopied`, for a
   * snippet that holds the value: give it to that snippet's `onCopied`.
   */
  children?: React.ReactNode | ((props: { markCopied: () => void }) => React.ReactNode);
}

/**
 * The one dialog for a value that is shown once: an API token, an application
 * secret, a satellite token, a wall link. It brings the title, the warning and
 * the one button, "I have saved it". Closing it any other way asks first while
 * nothing was copied, because the value is gone afterwards.
 */
export function ShownOnceDialog({
  open,
  onOpenChange,
  noun,
  value,
  hint,
  details = [],
  command,
  children,
}: ShownOnceDialogProps): React.ReactElement {
  const { confirmAction } = useConfirm();
  const [copied, setCopied] = React.useState(false);
  const markCopied = React.useCallback(() => setCopied(true), []);

  // A new value has not been copied yet.
  React.useEffect(() => setCopied(false), [value]);

  const requestClose = async () => {
    if (!copied) {
      const confirmed = await confirmAction({
        action: "closeUncopied",
        name: `the ${noun}`,
        effect: "You will not see it again. If you did not save it, you need a new one.",
      });
      if (!confirmed) return;
    }
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) void requestClose();
      }}
    >
      {/* Wide with a command or snippets: they are long and must stay readable. */}
      <DialogContent size={command || typeof children === "function" ? "lg" : "md"}>
        <DialogHeader>
          <DialogTitle>{`Copy your ${noun} now`}</DialogTitle>
          <DialogDescription>
            <strong className="font-medium text-foreground">You will not see it again.</strong>
            {hint ? <> {hint}</> : undefined}
          </DialogDescription>
        </DialogHeader>
        {/* The column may not grow with a long line of a snippet: the snippet scrolls. */}
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
          <CopyableValue value={value} noun={noun} selectOnMount onCopied={markCopied} />
          {details.map((detail) => (
            <div key={detail.label} className="grid min-w-0 gap-1.5">
              <Label>{detail.label}</Label>
              <CopyableValue value={detail.value} noun={detail.label} />
            </div>
          ))}
          {typeof children === "function" ? children({ markCopied }) : children}
          {command ? (
            <div className="grid min-w-0 gap-1.5">
              <Label>{command.label}</Label>
              <CodeBlock
                code={command.code}
                ariaLabel={command.label}
                copyNoun={command.label}
                maxHeight="none"
                // A long token would run under the copy button; a soft wrap copies as one line.
                wrap
                onCopied={markCopied}
              />
              {command.note}
            </div>
          ) : undefined}
        </div>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>I have saved it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
