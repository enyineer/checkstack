import { doneText } from "@checkstack/common";
import React from "react";
import { Check, CircleCheck } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import type { Page } from "@checkstack/oncall-common";
import { Button } from "@checkstack/ui";
import { OncallApi } from "../api";

const ACKNOWLEDGE_TOAST = {
  ok: "You are handling it.",
  fail: "Could not acknowledge the on-call alert",
};

/**
 * Acknowledge / Resolve of one on-call alert. Each button is gated by the
 * contract (`parent` read on the alert's system plus the operate rule); nothing
 * renders while the verdict is loading or when the caller may not act. Somebody
 * the alert was sent to may always acknowledge it, also without that rule.
 */
export const PageActions: React.FC<{
  page: Pick<Page, "id" | "systemId" | "status" | "title" | "notifiedMe">;
  size?: "sm" | "md";
}> = ({ page, size = "sm" }) => {
  const client = usePluginClient(OncallApi);
  const acknowledge = client.acknowledgePage.useGatedMutation({
    gateInput: { systemId: page.systemId },
    toast: ACKNOWLEDGE_TOAST,
  });
  const acknowledgeMine = client.acknowledgeNotifiedPage.useGatedMutation({
    toast: ACKNOWLEDGE_TOAST,
  });
  const resolve = client.resolvePage.useGatedMutation({
    gateInput: { systemId: page.systemId },
    toast: { ok: doneText({ thing: "On-call alert", done: "resolved" }), fail: "Could not resolve the on-call alert" },
  });
  const asResponder = !acknowledge.accessLoading && acknowledge.allowed;
  const canAcknowledge =
    page.status === "open" &&
    (asResponder ||
      (page.notifiedMe &&
        !acknowledge.accessLoading &&
        !acknowledgeMine.accessLoading &&
        acknowledgeMine.allowed));
  const canResolve =
    (page.status === "open" || page.status === "acknowledged") &&
    !resolve.accessLoading &&
    resolve.allowed;
  if (!canAcknowledge && !canResolve) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canAcknowledge && (
        <Button
          size={size}
          disabled={acknowledge.isPending || acknowledgeMine.isPending}
          aria-label={`Acknowledge ${page.title}`}
          onClick={() =>
            asResponder
              ? acknowledge.mutate({
                  systemId: page.systemId,
                  pageId: page.id,
                  via: "ui",
                })
              : acknowledgeMine.mutate({ pageId: page.id, via: "ui" })
          }
        >
          <Check className="mr-1.5 h-4 w-4" aria-hidden />
          Acknowledge
        </Button>
      )}
      {canResolve && (
        <Button
          size={size}
          variant="secondary"
          disabled={resolve.isPending}
          aria-label={`Resolve ${page.title}`}
          onClick={() =>
            resolve.mutate({ systemId: page.systemId, pageId: page.id })
          }
        >
          <CircleCheck className="mr-1.5 h-4 w-4" aria-hidden />
          Resolve
        </Button>
      )}
    </div>
  );
};
