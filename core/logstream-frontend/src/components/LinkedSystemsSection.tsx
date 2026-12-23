import { CHANGES_SAVED } from "@checkstack/common";
import { useMemo } from "react";
import {
  usePluginClient,
  useApi,
  accessApiRef,
  readyData,
} from "@checkstack/frontend-api";
import { StreamLinkedSystems } from "@checkstack/telemetry-frontend";
import { logstreamAccess, logstreamResourceTypes, LogstreamApi, type LogStream } from "@checkstack/logstream-common";

export interface LinkedSystemsSectionProps {
  stream: LogStream;
}

/**
 * Data wiring for the "Linked systems" settings section: the logstream links loader
 * (seed-once, `gcTime: 0`), the gated `setSystemLinks` mutation (its `allowed`
 * verdict drives manageability) and the observed `service.name` suggestions. The
 * shared card and read-state handling live in `StreamLinkedSystems`.
 */
export function LinkedSystemsSection({ stream }: LinkedSystemsSectionProps) {
  const streamId = stream.id;
  const client = usePluginClient(LogstreamApi);
  const accessApi = useApi(accessApiRef);
  // The global stream manage rule may link any readable system; a team editor
  // may only add systems they can manage (the stream inherits through each).
  const { allowed: allowAnyReadable } = accessApi.useAccess(logstreamAccess.manage);

  // `gcTime: 0` so a stale-while-revalidate entry cannot race the card's
  // one-shot seed (see query-invalidation.md).
  const links = client.listSystemLinks.useGatedQuery(
    { streamId },
    { gcTime: 0 },
  );

  // Suggestions are a hint only. `staleTime: 60_000` so refocusing the window
  // does not re-run the (bounded 5k-row) service-name scan on every refocus.
  const serviceNamesQuery = client.listServiceNames.useGatedQuery(
    { streamId },
    { staleTime: 60_000 },
  );
  const serviceNames = useMemo(
    () => readyData(serviceNamesQuery)?.serviceNames ?? [],
    [serviceNamesQuery],
  );
  const serviceNamesLoading = serviceNamesQuery.state === "loading";

  const saveMutation = client.setSystemLinks.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the linked systems" },
    gateInput: { streamId },
  });

  const { mutate: save, isPending: saving, allowed: canManage } = saveMutation;
  const onSave = useMemo(
    () => (systemIds: string[]) => save({ streamId, systemIds }),
    [save, streamId],
  );

  return (
    <StreamLinkedSystems
      streamId={streamId}
      accessResourceType={logstreamResourceTypes.stream}
      links={links}
      savedSystemIds={readyData(links)?.systemIds}
      onSave={onSave}
      saving={saving}
      canManage={canManage}
      allowAnyReadable={allowAnyReadable}
      serviceNames={serviceNames}
      serviceNamesLoading={serviceNamesLoading}
      description="Link this stream to the catalog systems it produces logs for. Linked systems surface this stream on their detail page and turn its error spikes into dashboard signals. Suggestions from observed service names are never applied automatically: click a chip to link that system."
    />
  );
}
