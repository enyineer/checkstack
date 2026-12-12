import {
  usePluginClient,
  useApi,
  accessApiRef,
  readyData,
} from "@checkstack/frontend-api";
import { QueryErrorState } from "@checkstack/ui";
import { StreamSystemLinksSettingsCard } from "@checkstack/catalog-frontend";
import { logstreamAccess, logstreamResourceTypes, LogstreamApi, type LogStream } from "@checkstack/logstream-common";

export interface LinkedSystemsSectionProps {
  stream: LogStream;
}

/**
 * Data wiring for the "Linked systems" settings section. The shared
 * {@link StreamSystemLinksSettingsCard} owns the draft + dirty + save-button
 * shell (identical across the three stream plugins); this component only wires
 * the logstream RPCs: the links loader (seed-once, `gcTime: 0`), the gated
 * `setSystemLinks` mutation (its `allowed` verdict drives manageability), and
 * the observed `service.name` suggestions.
 */
export function LinkedSystemsSection({ stream }: LinkedSystemsSectionProps) {
  const client = usePluginClient(LogstreamApi);
  const accessApi = useApi(accessApiRef);
  // The global stream manage rule may link any readable system; a team editor
  // may only add systems they can manage (the stream inherits through each).
  const { allowed: allowAnyReadable } = accessApi.useAccess(logstreamAccess.manage);

  // `gcTime: 0` so a stale-while-revalidate entry cannot race the card's
  // one-shot seed (see query-invalidation.md).
  const links = client.listSystemLinks.useGatedQuery(
    { streamId: stream.id },
    { gcTime: 0 },
  );

  // Suggestions are a hint only. `staleTime: 60_000` so refocusing the window
  // does not re-run the (bounded 5k-row) service-name scan on every refocus.
  const serviceNames = client.listServiceNames.useGatedQuery(
    { streamId: stream.id },
    { staleTime: 60_000 },
  );

  const saveMutation = client.setSystemLinks.useGatedMutation({
    toast: { ok: "Linked systems saved", fail: "Failed to save linked systems" },
    gateInput: { streamId: stream.id },
  });

  // A failed links read must not seed an empty draft (saving it would unlink
  // every system); a denied one hides the section.
  if (links.state === "denied") return null;
  if (links.state === "error") {
    return (
      <QueryErrorState
        error={links.error}
        resource="linked systems"
        onRetry={() => void links.refetch()}
      />
    );
  }

  return (
    <StreamSystemLinksSettingsCard
      accessResourceType={logstreamResourceTypes.stream}
      streamKey={stream.id}
      savedSystemIds={readyData(links)?.systemIds}
      onSave={(systemIds) => saveMutation.mutate({ streamId: stream.id, systemIds })}
      saving={saveMutation.isPending}
      canManage={saveMutation.allowed}
      allowAnyReadable={allowAnyReadable}
      suggestions={{
        serviceNames: readyData(serviceNames)?.serviceNames ?? [],
        loading: serviceNames.state === "loading",
      }}
      description="Link this stream to the catalog systems it produces logs for. Linked systems surface this stream on their detail page and turn its error spikes into dashboard signals. Suggestions from observed service names are never applied automatically - click a chip to link that system."
    />
  );
}
