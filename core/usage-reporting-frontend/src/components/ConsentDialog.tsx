import React, { useState } from "react";
import { ShieldCheck } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  useToast,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import {
  type ReportLevel,
  type UsageReportingLevel,
} from "@checkstack/usage-reporting-common";
import { PayloadDisclosure } from "./PayloadDisclosure";
import { UsageLevelCards } from "./UsageLevelCards";

export interface ConsentDialogProps {
  open: boolean;
  /** Persist the decision. Resolves once it is stored. */
  onDecide: (level: UsageReportingLevel) => Promise<void>;
}

/**
 * The consent step: why we ask, the levels, the exact payload for the chosen
 * level, and two equally weighted answers. Nothing is pre-selected and nothing
 * is sent until the admin picks one. The choice is required: there is no close
 * button, and Escape and a click outside do nothing, so the dialog goes away
 * only once a level (or "Don't share") has been saved.
 */
export function ConsentDialog({
  open,
  onDecide,
}: ConsentDialogProps): React.ReactElement {
  const toast = useToast();
  const [level, setLevel] = useState<ReportLevel | undefined>();
  const [saving, setSaving] = useState(false);

  const decide = async (next: UsageReportingLevel): Promise<void> => {
    setSaving(true);
    try {
      await onDecide(next);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not save your choice"));
    } finally {
      setSaving(false);
    }
  };

  return (
    // No `onOpenChange`: nothing but a saved decision closes this dialog.
    <Dialog open={open}>
      {/* `DialogContent` itself skips its entry animation when `isLowPower`. */}
      <DialogContent
        size="lg"
        hideCloseButton
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-muted-foreground" aria-hidden />
            Help shape what Checkstack builds next
          </DialogTitle>
          <DialogDescription>
            Anonymous usage data shows the Checkstack maintainers which
            features matter and where the product breaks, so they can decide
            what to build and fix next. You choose how much to share, and you
            can change it any time in Settings.
          </DialogDescription>
        </DialogHeader>

        <p className="rounded-md border border-border bg-surface-inset p-3 text-sm text-foreground">
          It is never sold and never shared. It is anonymous: no names, emails,
          URLs or hostnames, and sizes are only ranges. Nothing is sent until
          you choose.
        </p>

        <UsageLevelCards value={level} onChange={setLevel} disabled={saving} />

        <PayloadDisclosure level={level} />

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          {/* Equal weight on purpose: neither answer is the primary action. */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => void decide("off")}
            >
              Don&apos;t share
            </Button>
            <Button
              variant="secondary"
              disabled={level === undefined || saving}
              onClick={() => level !== undefined && void decide(level)}
            >
              Share usage data
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
