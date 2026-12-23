import { CHANGES_SAVED } from "@checkstack/common";
import { useMemo } from "react";
import {
  usePluginClient,
  useApi,
  accessApiRef,
  readyData,
} from "@checkstack/frontend-api";
import { StreamLinkedSystems } from "@checkstack/telemetry-frontend";
import { TracestreamApi, tracestreamAccess, tracestreamResourceTypes } from "@checkstack/tracestream-common";

export interface LinkedSystemsSectionProps {
  streamId: string;
}

/**
 * Data wiring for the "Linked systems" settings section: the tracestream links
 * loader (`gcTime: 0` so a background refetch never races the card's one-shot
 * seed), the gated `setSystemLinks` mutation and the observed service-name
 * suggestions (`listServices`). The shared card and read-state handling live in
 * `StreamLinkedSystems`.
 */
export function LinkedSystemsSection({ streamId }: LinkedSystemsSectionProps) {
  const client = usePluginClient(TracestreamApi);
  const accessApi = useApi(accessApiRef);
  // The global stream manage rule may link any readable system; a team editor
  // may only add systems they can manage (the stream inherits through each).
  const { allowed: allowAnyReadable } = accessApi.useAccess(tracestreamAccess.manage);

  // `gcTime: 0` so a stale-while-revalidate entry cannot race the card's
  // one-shot seed (see query-invalidation.md).
  const links = client.listSystemLinks.useGatedQuery(
    { streamId },
    { gcTime: 0 },
  );

  // Suggestions only; the observed service set changes slowly, so avoid a
  // refetch storm while the editor is open.
  const services = client.listServices.useGatedQuery(
    { streamId },
    { staleTime: 60_000 },
  );
  const servicesData = readyData(services);
  const serviceNamesLoading = services.state === "loading";
  const serviceNames = useMemo(
    () => servicesData?.services.map((s) => s.serviceName) ?? [],
    [servicesData],
  );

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
      accessResourceType={tracestreamResourceTypes.stream}
      links={links}
      savedSystemIds={readyData(links)?.systemIds}
      onSave={onSave}
      saving={saving}
      canManage={canManage}
      allowAnyReadable={allowAnyReadable}
      serviceNames={serviceNames}
      serviceNamesLoading={serviceNamesLoading}
      description="Link this trace stream to the catalog systems it reports for. Linked systems surface this stream on their detail page and in the dashboard."
    />
  );
}
