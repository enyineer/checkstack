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
  DialogCancel,
} from "@checkstack/ui";
import { CatalogApi } from "@checkstack/catalog-common";
import { OncallApi } from "../api";
import { alertPlan, alertQuestion } from "../onCallView.logic";

/** Why the people on call cannot be alerted now (null when they can). */
function disabledReason({
  loading,
  result,
}: {
  loading: boolean;
  result: OnCallResult | undefined;
}): string | null {
  if (loading) return "Checking who is on call";
  if (!result) return loadErrorText({ thing: "who is on call" });
  if (result.unknownReason) {
    return `Who is on call is unknown: ${result.unknownReason}`;
  }
  if (alertPlan({ escalation: result.escalation }).steps.length === 0) {
    return "There is nobody to alert: nobody is on call right now.";
  }
  return null;
}

export interface PageOnCallButtonProps {
  systemId: string;
  /** Named in the question; read from the catalog when the caller has only the id. */
  systemName?: string;
  problemId?: string;
  incidentId?: string;
  /** Shown in the alert. */
  message?: string;
}

/**
 * "Alert the people on call": notifies them for the system right now, on every
 * channel they use, and escalates until somebody acknowledges. The question
 * names who is alerted, for which system, and who is next.
 *
 * Renders nothing until the access verdict is known (no flash) and nothing
 * when the caller may not do it, or when nobody is set up to be on call for
 * the system. While it cannot be used the reason is written under the button:
 * a tooltip does not exist on a phone.
 */
export const PageOnCallButton: React.FC<PageOnCallButtonProps> = ({
  systemId,
  systemName,
  problemId,
  incidentId,
  message,
}) => {
  const client = usePluginClient(OncallApi);
  const catalogClient = usePluginClient(CatalogApi);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const onCall = client.whoIsOnCallForSystem.useGatedQuery({ systemId });
  // Enrichment: without the name the question still names the people.
  const system = readyData(
    catalogClient.getSystem.useGatedQuery(
      { systemId },
      { enabled: systemName === undefined && open },
    ),
  );
  const alertMutation = client.pageSystem.useGatedMutation({
    gateInput: { systemId },
    toast: {
      ok: "The people on call are alerted.",
      fail: "Could not alert the people on call",
    },
    // The toast cannot carry a link: open the alert so its timeline is in view.
    onSuccess: ({ pageId }) => {
      setOpen(false);
      void navigate(resolveRoute(oncallRoutes.routes.pageDetail, { pageId }));
    },
  });
  if (alertMutation.accessLoading || !alertMutation.allowed) return null;

  const result = readyData(onCall);
  if (result && !result.attached) return null;

  const loading = onCall.state === "loading" || onCall.state === "idle";
  const reason = disabledReason({ loading, result });
  const question = result
    ? alertQuestion({
        plan: alertPlan({ escalation: result.escalation }),
        systemName: systemName ?? system?.name,
      })
    : null;

  return (
    <div className="space-y-1">
      <Button
        variant="secondary"
        disabled={reason !== null}
        aria-describedby={reason ? `oncall-alert-reason-${systemId}` : undefined}
        onClick={() => setOpen(true)}
      >
        <BellRing className="mr-2 h-4 w-4" aria-hidden />
        Alert the people on call
      </Button>
      {reason && (
        <p
          id={`oncall-alert-reason-${systemId}`}
          className="max-w-xs text-xs text-muted-foreground"
        >
          {reason}
        </p>
      )}
      <Dialog open={open && question !== null} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{question?.title}</DialogTitle>
            <DialogDescription>
              {question?.next} They are notified right away on every channel
              they use, including phone calls, even during quiet hours.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogCancel onClick={() => setOpen(false)}>Cancel</DialogCancel>
            <Button
              disabled={alertMutation.isPending}
              onClick={() =>
                alertMutation.mutate({
                  systemId,
                  problemId,
                  incidentId,
                  message,
                })
              }
            >
              Alert now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
