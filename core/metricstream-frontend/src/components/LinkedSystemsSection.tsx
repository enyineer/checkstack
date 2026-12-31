import { useMemo } from "react";
import {
  usePluginClient,
  useApi,
  accessApiRef,
  readyData,
} from "@checkstack/frontend-api";
import { StreamLinkedSystems } from "@checkstack/telemetry-frontend";
import { metricstreamAccess, metricstreamResourceTypes, MetricstreamApi, type MetricStream } from "@checkstack/metricstream-common";
import { useServiceNameSuggestions } from "../hooks/useServiceNameSuggestions";

export interface LinkedSystemsSectionProps {
  stream: MetricStream;
}

/**
 * Data wiring for the "Linked systems" settings section: the metricstream links
 * loader (seed-once, `gcTime: 0`), the gated `setSystemLinks` mutation and the
 * observed `service.name` suggestions (sampled from metric label values). The
 * shared card and read-state handling live in `StreamLinkedSystems`.
 */
export function LinkedSystemsSection({ stream }: LinkedSystemsSectionProps) {
  const streamId = stream.id;
  const client = usePluginClient(MetricstreamApi);
  const accessApi = useApi(accessApiRef);
  // The global stream manage rule may link any readable system; a team editor
  // may only add systems they can manage (the stream inherits through each).
  const { allowed: allowAnyReadable } = accessApi.useAccess(metricstreamAccess.manage);

  // `gcTime: 0` so a stale-while-revalidate entry cannot race the card's
  // one-shot seed (see query-invalidation.md).
  const links = client.listSystemLinks.useGatedQuery(
    { streamId },
    { gcTime: 0, keepOnError: true },
  );

  const { serviceNames, loading: serviceNamesLoading } =
    useServiceNameSuggestions(streamId);

  const saveMutation = client.setSystemLinks.useGatedMutation({
    toast: { fail: "Could not save the linked systems" },
    gateInput: { streamId },
  });

  const { mutateAsync: save, allowed: canManage } = saveMutation;
  const onSave = useMemo(
    () => (systemIds: string[]) => save({ streamId, systemIds }),
    [save, streamId],
  );

  return (
    <StreamLinkedSystems
      streamId={streamId}
      accessResourceType={metricstreamResourceTypes.stream}
      links={links}
      savedSystemIds={readyData(links)?.systemIds}
      onSave={onSave}
      canManage={canManage}
      allowAnyReadable={allowAnyReadable}
      serviceNames={serviceNames}
      serviceNamesLoading={serviceNamesLoading}
      description="Choose the systems these metrics belong to. Their pages then show this stream, and its problems count as theirs."
    />
  );
}
