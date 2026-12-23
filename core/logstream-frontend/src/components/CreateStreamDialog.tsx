import { extractErrorMessage, resolveRoute, doneText } from "@checkstack/common";
import { useState } from "react";
import { useApi, usePluginClient, accessApiRef } from "@checkstack/frontend-api";
import { teamCreateErrorMessage } from "@checkstack/auth-frontend";
import { CreateStreamDialog as SharedCreateStreamDialog } from "@checkstack/telemetry-frontend";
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
 * Create-log-stream dialog: the shared telemetry create dialog rendered from
 * `logStreamCreateForm`. The submit is gated on the contract-derived create verdict
 * via `useGatedMutation(createStream)`, and a team-scoped creator picks the
 * owning team. A failed create stays open with the reason inline.
 */
export function CreateStreamDialog({
  open,
  onOpenChange,
}: CreateStreamDialogProps) {
  const client = usePluginClient(LogstreamApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Global manage verdict drives whether the creator may make a global stream.
  const { allowed: allowGlobal } = accessApi.useAccess(logstreamAccess.manage);

  const createMutation = client.createStream.useGatedMutation({
    toast: { ok: (stream) => doneText({ thing: stream.name, done: "created" }) },
    onSuccess: (stream) => {
      onOpenChange(false);
      navigate(resolveRoute(logstreamRoutes.routes.detail, { streamId: stream.id }));
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) setOwnerTeamError(inline);
      else setFormError(extractErrorMessage(error, "Could not create the stream."));
    },
  });

  const clearErrors = () => {
    setOwnerTeamError(null);
    setFormError(null);
  };

  return (
    <SharedCreateStreamDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) clearErrors();
        onOpenChange(next);
      }}
      kind="log"
      description="Collects logs from your apps and servers. After you create it, create a source to start sending logs."
      form={logStreamCreateForm}
      idPrefix="logstream-create"
      allowGlobal={allowGlobal}
      creating={createMutation.isPending}
      teamError={ownerTeamError}
      formError={formError}
      onTeamChange={clearErrors}
      onCreate={(input) => {
        setFormError(null);
        return createMutation.mutateAsync(input);
      }}
    />
  );
}
