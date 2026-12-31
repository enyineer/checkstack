import { resolveRoute, doneText, userFacingErrorText } from "@checkstack/common";
import { useState } from "react";
import { useApi, usePluginClient, accessApiRef } from "@checkstack/frontend-api";
import { teamCreateErrorMessage } from "@checkstack/auth-frontend";
import { CreateStreamDialog as SharedCreateStreamDialog } from "@checkstack/telemetry-frontend";
import {
  MetricstreamApi,
  metricstreamAccess,
  metricstreamRoutes,
  metricStreamCreateForm,
} from "@checkstack/metricstream-common";
import { useNavigate } from "react-router";

export interface CreateStreamDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Stay on this page and hand over the new stream. Default: open the stream. */
  onCreated?: (stream: { id: string; name: string }) => void;
}

/**
 * Create-metric-stream dialog: the shared telemetry create dialog rendered from
 * `metricStreamCreateForm`. The submit is gated on the contract-derived create verdict
 * via `useGatedMutation(createStream)`, and a team-scoped creator picks the
 * owning team. A failed create stays open with the reason inline.
 */
export function CreateStreamDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateStreamDialogProps) {
  const client = usePluginClient(MetricstreamApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Global manage verdict drives whether the creator may make a global stream.
  const { allowed: allowGlobal } = accessApi.useAccess(metricstreamAccess.manage);

  const createMutation = client.createStream.useGatedMutation({
    toast: { ok: (stream) => doneText({ thing: stream.name, done: "created" }) },
    onSuccess: (stream) => {
      onOpenChange(false);
      if (onCreated) onCreated({ id: stream.id, name: stream.name });
      else navigate(resolveRoute(metricstreamRoutes.routes.detail, { streamId: stream.id }));
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) setOwnerTeamError(inline);
      else setFormError(userFacingErrorText({ error, fallback: "Could not create the stream." }));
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
      signal="metrics"
      form={metricStreamCreateForm}
      idPrefix="metricstream-create"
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
