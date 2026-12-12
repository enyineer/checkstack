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
  LogstreamApi,
  logstreamAccess,
  logstreamRoutes,
  logStreamCreateForm,
} from "@checkstack/logstream-common";
import { useNavigate } from "react-router";

export interface CreateStreamDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Create-stream dialog, rendered from `logStreamCreateForm`. The submit is gated on
 * the contract-derived create verdict via `useGatedMutation(createStream)` so
 * the button can never drift from the call it guards, and a team-scoped
 * creator picks the owning team.
 */
export function CreateStreamDialog({
  open,
  onOpenChange,
}: CreateStreamDialogProps) {
  const client = usePluginClient(LogstreamApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);

  // Global manage verdict drives whether the creator may make a global stream.
  const { allowed: allowGlobal } = accessApi.useAccess(logstreamAccess.manage);

  const createMutation = client.createStream.useGatedMutation({
    toast: { ok: (stream) => `Created ${stream.name}`, fail: "Failed to create stream" },
    onSuccess: (stream) => {
      onOpenChange(false);
      navigate(resolveRoute(logstreamRoutes.routes.detail, { streamId: stream.id }));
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
          <DialogTitle>New log stream</DialogTitle>
          <DialogDescription>
            A stream receives your logs over OTLP, native JSON or syslog. Mint a source token after creating it to start shipping.
          </DialogDescription>
        </DialogHeader>

        {/* Mounted only while open, so every open starts empty. */}
        {open && (
          <CreateStreamForm
            form={logStreamCreateForm}
            idPrefix="logstream-create"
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
