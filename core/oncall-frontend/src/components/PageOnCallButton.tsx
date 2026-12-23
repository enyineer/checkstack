import React, { useState } from "react";
import { useNavigate } from "react-router";
import { BellRing } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute, loadErrorText } from "@checkstack/common";
import { oncallRoutes, type OnCallResult } from "@checkstack/oncall-common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Tooltip,
  DialogCancel,
} from "@checkstack/ui";
import { OncallApi } from "../api";

/** Why the button is off (null when on-call can be paged). */
function disabledReason({
  loading,
  result,
}: {
  loading: boolean;
  result: OnCallResult | undefined;
}): string | null {
  if (loading) return "Checking who is on call";
  if (!result) return loadErrorText({ thing: "who is on call" });
  if (!result.attached) {
    return "Nobody is on call for this system: attach an on-call schedule first";
  }
  if (result.unknownReason) {
    return `Who is on call is unknown: ${result.unknownReason}`;
  }
  return null;
}

export interface PageOnCallButtonProps {
  systemId: string;
  problemId?: string;
  incidentId?: string;
  /** Shown in the page. */
  message?: string;
}

/**
 * "Page on-call": notifies the people on call for the system right now, on
 * every channel they use, and escalates until somebody acknowledges.
 *
 * Renders nothing until the access verdict is known (no flash) and nothing
 * when the caller may not page. Disabled with a reason while nobody is
 * attached to the system.
 */
export const PageOnCallButton: React.FC<PageOnCallButtonProps> = ({
  systemId,
  problemId,
  incidentId,
  message,
}) => {
  const client = usePluginClient(OncallApi);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const onCall = client.whoIsOnCallForSystem.useGatedQuery({ systemId });
  const page = client.pageSystem.useGatedMutation({
    gateInput: { systemId },
    toast: { ok: "The people on call are alerted.", fail: "Could not alert the people on call" },
    // The toast cannot carry a link: open the page so its timeline is in view.
    onSuccess: ({ pageId }) => {
      setOpen(false);
      void navigate(resolveRoute(oncallRoutes.routes.pageDetail, { pageId }));
    },
  });
  if (page.accessLoading || !page.allowed) return null;

  const reason = disabledReason({
    loading: onCall.state === "loading" || onCall.state === "idle",
    result: readyData(onCall),
  });
  const disabled = reason !== null;

  const trigger = (
    <Button
      variant="secondary"
      disabled={disabled}
      onClick={() => setOpen(true)}
    >
      <BellRing className="mr-2 h-4 w-4" aria-hidden />
      Page on-call
    </Button>
  );

  return (
    <>
      {disabled && reason ? (
        <Tooltip content={reason}>
          <span tabIndex={0}>{trigger}</span>
        </Tooltip>
      ) : (
        trigger
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Page the people on call?</DialogTitle>
            <DialogDescription>
              They are notified right away on every channel they use, including
              phone calls, even during quiet hours. If nobody acknowledges, the
              page escalates to the next level.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogCancel onClick={() => setOpen(false)}>Cancel</DialogCancel>
            <Button
              disabled={page.isPending}
              onClick={() =>
                page.mutate({ systemId, problemId, incidentId, message })
              }
            >
              Page now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
