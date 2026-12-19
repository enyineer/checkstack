import { useMemo } from "react";
import {
  ExtensionSlot,
  readyData,
  usePluginClient,
  useApi,
  accessApiRef,
} from "@checkstack/frontend-api";
import { QueryErrorState } from "@checkstack/ui";
import {
  StreamSystemLinksSlot,
  type StreamSystemLinksSlotContext,
} from "@checkstack/telemetry-common";
import { metricstreamAccess, metricstreamResourceTypes, MetricstreamApi, type MetricStream } from "@checkstack/metricstream-common";
import { useServiceNameSuggestions } from "../hooks/useServiceNameSuggestions";

export interface LinkedSystemsSectionProps {
  stream: MetricStream;
}

/**
 * Data wiring for the "Linked systems" settings section. The catalog
 * fills `StreamSystemLinksSlot` with the shared card, which owns the draft + dirty + save-button
 * shell (identical across the three stream plugins); this component only wires
 * the metricstream RPCs: the links loader (seed-once, `gcTime: 0`), the gated
 * `setSystemLinks` mutation (its `allowed` verdict drives manageability), and
 * the observed `service.name` suggestions (sampled from metric label values).
 */
export function LinkedSystemsSection({ stream }: LinkedSystemsSectionProps) {
  const client = usePluginClient(MetricstreamApi);
  const accessApi = useApi(accessApiRef);
  // The global stream manage rule may link any readable system; a team editor
  // may only add systems they can manage (the stream inherits through each).
  const { allowed: allowAnyReadable } = accessApi.useAccess(metricstreamAccess.manage);

  // `gcTime: 0` so a stale-while-revalidate entry cannot race the card's
  // one-shot seed (see query-invalidation.md).
  const links = client.listSystemLinks.useGatedQuery(
    { streamId: stream.id },
    { gcTime: 0 },
  );

  const { serviceNames, loading: serviceNamesLoading } =
    useServiceNameSuggestions(stream.id);

  const saveMutation = client.setSystemLinks.useGatedMutation({
    toast: { ok: "Linked systems saved", fail: "Failed to save linked systems" },
    gateInput: { streamId: stream.id },
  });

  const savedSystemIds = readyData(links)?.systemIds;
  const { mutate: save, isPending: saving, allowed: canManage } = saveMutation;
  const context = useMemo<StreamSystemLinksSlotContext>(
    () => ({
      accessResourceType: metricstreamResourceTypes.stream,
      streamKey: stream.id,
      savedSystemIds,
      onSave: (systemIds) => save({ streamId: stream.id, systemIds }),
      saving,
      canManage,
      allowAnyReadable,
      suggestions: { serviceNames, loading: serviceNamesLoading },
      description:
        "Link this stream to the catalog systems it reports metrics for. Linked systems surface this stream on their detail page and turn its scrape failures and cardinality overflows into dashboard signals. Suggestions from observed service names are never applied automatically - click a chip to link that system.",
    }),
    [
      stream.id,
      savedSystemIds,
      save,
      saving,
      canManage,
      allowAnyReadable,
      serviceNames,
      serviceNamesLoading,
    ],
  );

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

  return <ExtensionSlot slot={StreamSystemLinksSlot} context={context} />;
}
