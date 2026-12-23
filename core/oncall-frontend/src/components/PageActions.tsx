import { doneText } from "@checkstack/common";
import React from "react";
import { Check, CircleCheck } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import type { Page } from "@checkstack/oncall-common";
import { Button } from "@checkstack/ui";
import { OncallApi } from "../api";

/**
 * Acknowledge / Resolve of one page. Each button is gated by the contract
 * (`parent` read on the page's system plus the operate rule); nothing renders
 * while the verdict is loading or when the caller may not act.
 */
export const PageActions: React.FC<{
  page: Pick<Page, "id" | "systemId" | "status" | "title">;
  size?: "sm" | "md";
}> = ({ page, size = "sm" }) => {
  const client = usePluginClient(OncallApi);
  const acknowledge = client.acknowledgePage.useGatedMutation({
    gateInput: { systemId: page.systemId },
    toast: { ok: "Page acknowledged.", fail: "Could not acknowledge the page" },
  });
  const resolve = client.resolvePage.useGatedMutation({
    gateInput: { systemId: page.systemId },
    toast: { ok: doneText({ thing: "Page", done: "resolved" }), fail: "Could not resolve the page" },
  });
  const canAcknowledge =
    page.status === "open" && !acknowledge.accessLoading && acknowledge.allowed;
  const canResolve =
    (page.status === "open" || page.status === "acknowledged") &&
    !resolve.accessLoading &&
    resolve.allowed;
  if (!canAcknowledge && !canResolve) return null;
  return (
    <div className="flex items-center gap-2">
      {canAcknowledge && (
        <Button
          size={size}
          disabled={acknowledge.isPending}
          aria-label={`Acknowledge ${page.title}`}
          onClick={() =>
            acknowledge.mutate({
              systemId: page.systemId,
              pageId: page.id,
              via: "ui",
            })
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
