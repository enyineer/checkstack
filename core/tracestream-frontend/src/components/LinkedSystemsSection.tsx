import { useMemo } from "react";
import {
  usePluginClient,
  useApi,
  accessApiRef,
  readyData,
} from "@checkstack/frontend-api";
import { QueryErrorState } from "@checkstack/ui";
import { StreamSystemLinksSettingsCard } from "@checkstack/catalog-frontend";
import { TracestreamApi, tracestreamAccess, tracestreamResourceTypes } from "@checkstack/tracestream-common";

export interface LinkedSystemsSectionProps {
  streamId: string;
}

/**
 * "Linked systems" settings section: explicit links from this trace stream to
 * catalog systems. All the draft / dirty / save-button chrome lives in the
 * shared {@link StreamSystemLinksSettingsCard} (so the three stream plugins
 * cannot drift); this wrapper only supplies the tracestream RPC - the saved set
 * (`listSystemLinks`, loaded `gcTime: 0` so a background refetch never races the
 * card's one-shot seed), the observed `service.name` suggestions
 * (`listServices`), and the gated `setSystemLinks` mutation.
 */
export function LinkedSystemsSection({ streamId }: LinkedSystemsSectionProps) {
  const client = usePluginClient(TracestreamApi);
  const accessApi = useApi(accessApiRef);
  // The global stream manage rule may link any readable system; a team editor
  // may only add systems they can manage (the stream inherits through each).
  const { allowed: allowAnyReadable } = accessApi.useAccess(tracestreamAccess.manage);

  const links = client.listSystemLinks.useGatedQuery({ streamId }, { gcTime: 0 });
  const services = client.listServices.useGatedQuery(
    { streamId },
    // Suggestions only; the observed service set changes slowly, so avoid a
    // refetch storm while the editor is open.
    { staleTime: 60_000 },
  );

  const saveMutation = client.setSystemLinks.useGatedMutation({
    toast: { ok: "Linked systems saved", fail: "Failed to save linked systems" },
    gateInput: { streamId },
  });

  const servicesData = readyData(services);
  const servicesLoading = services.state === "loading";
  const suggestions = useMemo(
    () => ({
      serviceNames: servicesData?.services.map((s) => s.serviceName) ?? [],
      loading: servicesLoading,
    }),
    [servicesData, servicesLoading],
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

  return (
    <StreamSystemLinksSettingsCard
      accessResourceType={tracestreamResourceTypes.stream}
      streamKey={streamId}
      savedSystemIds={readyData(links)?.systemIds}
      onSave={(systemIds) => saveMutation.mutate({ streamId, systemIds })}
      saving={saveMutation.isPending}
      canManage={saveMutation.allowed}
      allowAnyReadable={allowAnyReadable}
      suggestions={suggestions}
      description="Link this trace stream to the catalog systems it reports for. Linked systems surface this stream on their detail page and in the dashboard."
    />
  );
}
