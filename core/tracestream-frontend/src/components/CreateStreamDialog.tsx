import { resolveRoute } from "@checkstack/common";
import { useState } from "react";
import { useApi, usePluginClient, accessApiRef } from "@checkstack/frontend-api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@checkstack/ui";
import { teamCreateErrorMessage } from "@checkstack/auth-frontend";
import { CreateStreamForm } from "@checkstack/telemetry-frontend";
import {
  TracestreamApi,
  tracestreamAccess,
  tracestreamRoutes,
  traceStreamCreateForm,
} from "@checkstack/tracestream-common";
import { useNavigate } from "react-router";

export interface CreateStreamDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Create-stream dialog, rendered from `traceStreamCreateForm`. The submit is gated on
 * the contract-derived create verdict via `useGatedMutation(createStream)` so
 * the button can never drift from the call it guards, and a team-scoped
 * creator picks the owning team.
 */
export function CreateStreamDialog({
  open,
  onOpenChange,
}: CreateStreamDialogProps) {
  const client = usePluginClient(TracestreamApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);

  // Global manage verdict drives whether the creator may make a global stream.
  const { allowed: allowGlobal } = accessApi.useAccess(tracestreamAccess.manage);

  const createMutation = client.createStream.useGatedMutation({
    toast: { ok: (stream) => `Created ${stream.name}`, fail: "Failed to create stream" },
    onSuccess: (stream) => {
      onOpenChange(false);
      navigate(resolveRoute(tracestreamRoutes.routes.detail, { streamId: stream.id }));
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) setOwnerTeamError(inline);
    },
  });

  const handleClose = (next: boolean) => {
    if (!next) setOwnerTeamError(null);
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent size="default">
        <DialogHeader>
          <DialogTitle>New trace stream</DialogTitle>
          <DialogDescription>
            A stream receives your spans over OTLP. Mint a source token and point your OpenTelemetry exporter at it after creating it to start ingesting traces.
          </DialogDescription>
        </DialogHeader>

        {/* Mounted only while open, so every open starts empty. */}
        {open && (
          <CreateStreamForm
            form={traceStreamCreateForm}
            idPrefix="tracestream-create"
            allowGlobal={allowGlobal}
            teamError={ownerTeamError}
            onTeamChange={() => setOwnerTeamError(null)}
            onCreate={(input) => createMutation.mutateAsync(input)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
