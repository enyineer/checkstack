import { resolveRoute, doneText } from "@checkstack/common";
import { useNavigate } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import { StreamDangerZone } from "@checkstack/telemetry-frontend";
import {
  TracestreamApi,
  type TraceStream,
  tracestreamRoutes,
} from "@checkstack/tracestream-common";

export interface DangerZoneSectionProps {
  stream: TraceStream;
}

/**
 * Settings "Danger zone": permanently delete the stream. Gated on the
 * contract-derived `deleteStream` verdict via `useGatedMutation`, so a
 * read-only viewer never sees the section. Deletion is irreversible (it
 * cascades every trace, span, bucket, token, service/operation stat and important event), so it is guarded by a typed-name confirmation. On
 * success we navigate back to the streams list - the just-deleted detail route
 * would otherwise 404.
 */
export function DangerZoneSection({ stream }: DangerZoneSectionProps) {
  const client = usePluginClient(TracestreamApi);
  const navigate = useNavigate();

  const deleteMutation = client.deleteStream.useGatedMutation({
    toast: { ok: doneText({ thing: "Stream", done: "deleted" }), fail: "Could not delete the stream" },
    gateInput: { id: stream.id },
    onSuccess: () => {
      navigate(resolveRoute(tracestreamRoutes.routes.home));
    },
  });

  // Hide the whole section from anyone who cannot delete this stream.
  if (!deleteMutation.allowed) return null;

  return (
    <StreamDangerZone
      streamName={stream.name}
      owned="trace, span, aggregate, service stat and source token"
      description="Deleting a stream permanently removes its traces, spans, aggregates, service stats and source tokens. Shippers using its tokens stop being authorized. This cannot be undone."
      pending={deleteMutation.isPending}
      onDelete={() => deleteMutation.mutate({ id: stream.id })}
    />
  );
}
