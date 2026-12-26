import { resolveRoute } from "@checkstack/common";
import {
  readyData, usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import type { SystemTabSectionsSlot } from "@checkstack/catalog-common";
import { LinkedStreamsCard } from "@checkstack/telemetry-frontend";
import { Waypoints } from "lucide-react";
import { QueryErrorState } from "@checkstack/ui";
import {
  TracestreamApi,
  tracestreamRoutes,
} from "@checkstack/tracestream-common";

type SlotProps = SlotContext<typeof SystemTabSectionsSlot>;

/**
 * `SystemTabSectionsSlot` filler: a compact "Traces" card of the trace streams
 * explicitly linked to this system, deep-linking to each stream's detail page.
 * The chrome + self-hide-when-empty behavior lives in the shared
 * {@link LinkedStreamsCard} (so the logs/metrics/traces cards on one system page
 * match); this filler only fetches `listStreamsForSystem` (RLAC post-filtered to
 * the caller's readable streams, so every offered link resolves).
 */
export function TraceSystemLinksCard({ system }: SlotProps) {
  const client = usePluginClient(TracestreamApi);
  const read = client.listStreamsForSystem.useGatedQuery({
    systemId: system.id,
  });
  // false-all-clear-safe: a failed or denied read shows no statement at all.
  const statuses = readyData(
    client.listLinkedStreamStatuses.useGatedQuery({ systemIds: [system.id] }),
  )?.matches;

  // A failed read says so (the card would otherwise self-hide as if nothing
  // were linked); denied / loading render nothing.
  if (read.state === "error") {
    return (
      <QueryErrorState
        error={read.error}
        resource="linked trace streams"
        onRetry={() => void read.refetch()}
      />
    );
  }
  if (read.state !== "ready") return null;

  return (
    <LinkedStreamsCard
      title="Traces"
      icon={Waypoints}
      streams={read.data.streams}
      statuses={statuses}
      buildHref={(streamId) =>
        resolveRoute(tracestreamRoutes.routes.detail, { streamId })
      }
    />
  );
}
