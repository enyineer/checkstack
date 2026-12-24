import { resolveRoute, doneText } from "@checkstack/common";
import { useNavigate } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import { StreamDangerZone } from "@checkstack/telemetry-frontend";
import {
  LogstreamApi,
  type LogStream,
  logstreamRoutes,
} from "@checkstack/logstream-common";

export interface DangerZoneSectionProps {
  stream: LogStream;
}

/**
 * Settings "Danger zone": permanently delete the stream. Gated on the
 * contract-derived `deleteStream` verdict via `useGatedMutation`, so a
 * read-only viewer never sees the section. Deletion is irreversible (it
 * cascades every raw line, bucket, pattern, token and important event), so it is guarded by a typed-name confirmation. On
 * success we navigate back to the streams list - the just-deleted detail route
 * would otherwise 404.
 */
export function DangerZoneSection({ stream }: DangerZoneSectionProps) {
  const client = usePluginClient(LogstreamApi);
  const navigate = useNavigate();

  const deleteMutation = client.deleteStream.useGatedMutation({
    toast: { ok: doneText({ thing: "Stream", done: "deleted" }), fail: "Could not delete the stream" },
    gateInput: { id: stream.id },
    onSuccess: () => {
      navigate(resolveRoute(logstreamRoutes.routes.home));
    },
  });

  // Hide the whole section from anyone who cannot delete this stream.
  if (!deleteMutation.allowed) return null;

  return (
    <StreamDangerZone
      streamName={stream.name}
      keeps="log lines and patterns"
      pending={deleteMutation.isPending}
      onDelete={() => deleteMutation.mutate({ id: stream.id })}
    />
  );
}
