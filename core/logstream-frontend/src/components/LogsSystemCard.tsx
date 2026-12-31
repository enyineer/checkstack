import { resolveRoute } from "@checkstack/common";
import { readyData, usePluginClient, type SlotContext } from "@checkstack/frontend-api";
import type { SystemTabSectionsSlot } from "@checkstack/catalog-common";
import { LinkedStreamsCard } from "@checkstack/telemetry-frontend";
import { QueryErrorState } from "@checkstack/ui";
import { ScrollText } from "lucide-react";
import { LogstreamApi, logstreamRoutes } from "@checkstack/logstream-common";

type SlotProps = SlotContext<typeof SystemTabSectionsSlot>;

/**
 * Compact "Logs" card on the catalog system detail page: the log streams
 * EXPLICITLY linked to this system, each deep-linking to the stream detail page.
 * The shared {@link LinkedStreamsCard} owns the chrome (opaque `bg-card`, empty
 * self-hide) shared across the three stream plugins; this filler only fetches
 * `listStreamsForSystem` (RLAC post-filtered to readable streams) and supplies
 * the route builder.
 */
export function LogsSystemCard({ system }: SlotProps) {
  const client = usePluginClient(LogstreamApi);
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
        resource="linked log streams"
        onRetry={() => void read.refetch()}
      />
    );
  }
  if (read.state !== "ready") return null;

  return (
    <LinkedStreamsCard
      title="Logs"
      icon={ScrollText}
      streams={read.data.streams}
      statuses={statuses}
      buildHref={(streamId) =>
        resolveRoute(logstreamRoutes.routes.detail, { streamId })
      }
    />
  );
}
