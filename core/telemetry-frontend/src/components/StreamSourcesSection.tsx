import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  accessApiRef,
  emptyStateTitle,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  Card,
  CardHeader,
  CardHeaderRow,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  EmptyState,
  QueryErrorState,
} from "@checkstack/ui";
import { Antenna, Plus } from "lucide-react";
import {
  TelemetryApi,
  telemetryAccess,
  telemetryResourceTypes,
  type TelemetrySignal,
} from "@checkstack/telemetry-common";
import {
  indexSourceTypes,
  shouldHideSourcesSection,
} from "../lib/sources-section.logic";
import { SourceInstanceList } from "./SourceInstanceList";
import { sourceCreateHref } from "../lib/source-editor.logic";

export interface StreamSourcesSectionProps {
  /** The telemetry signal this stream owns (logs / metrics / traces). */
  signal: TelemetrySignal;
  /** The owning stream's id, used as the binding target for new sources. */
  streamId: string;
}

/**
 * Embeddable "Sources" section for a stream detail page. Lists the telemetry
 * source instances bound to this stream for its signal and lets managers add,
 * edit, delete, test and (for webhook types) rotate them.
 *
 * SELF-HIDING: renders nothing when the signal has no contributed source types
 * AND the stream has no bound sources, so a stream page shows no empty shell
 * before any source type ships. Mount it unconditionally; it decides.
 */
export function StreamSourcesSection({
  signal,
  streamId,
}: StreamSourcesSectionProps) {
  const client = usePluginClient(TelemetryApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const location = useLocation();
  // The editor presets this stream's binding (and narrows the catalog to its
  // signal), then returns here.
  const openCreate = () =>
    void navigate(
      sourceCreateHref({
        signal,
        streamId,
        returnTo: `${location.pathname}${location.search}`,
      }),
    );

  const typesRead = client.listSourceTypes.useGatedQuery({ signal });
  const sourcesRead = client.listSources.useGatedQuery({ streamId, signal });

  // Only ready data is used below: the denied / loading / error states return
  // before the list or its empty state renders.
  const typesData = readyData(typesRead);
  const sourcesData = readyData(sourcesRead);

  const sourceTypes = useMemo(
    () => typesData?.sourceTypes ?? [],
    [typesData],
  );
  const sources = useMemo(() => sourcesData?.sources ?? [], [sourcesData]);
  const typeIndex = useMemo(
    () => indexSourceTypes(sourceTypes),
    [sourceTypes],
  );

  const { allowed: canCreate } = accessApi.useProcedureAccess(
    TelemetryApi.contract.createSource,
  );
  const resourceIds = useMemo(() => sources.map((s) => s.id), [sources]);
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: telemetryAccess.manage,
    objectType: telemetryResourceTypes.source,
    resourceIds,
  });

  // Testing a source's connection is the operate level (a team grant gives it
  // at manage level), so a responder can test sources they cannot edit.
  const { canAccess: canOperate } = accessApi.useResourceAccess({
    accessRule: telemetryAccess.operate,
    objectType: telemetryResourceTypes.source,
    resourceIds,
  });

  // Don't flash an empty shell while the first load resolves; decide once data
  // is in. Both queries filter by signal, so this is a pure emptiness check.
  // A caller who may not read sources gets no section at all.
  if (typesRead.state === "denied" || sourcesRead.state === "denied") return null;
  // A failed read must never look like "no sources": show the error instead.
  if (typesRead.state === "error" || sourcesRead.state === "error") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Sources</CardTitle>
        </CardHeader>
        <CardContent>
          <QueryErrorState
            error={typesRead.state === "error" ? typesRead.error : sourcesRead.state === "error" ? sourcesRead.error : undefined}
            resource="sources"
            onRetry={() => {
              if (typesRead.state === "error") void typesRead.refetch();
              if (sourcesRead.state === "error") void sourcesRead.refetch();
            }}
          />
        </CardContent>
      </Card>
    );
  }
  if (typesRead.state !== "ready" || sourcesRead.state !== "ready") return null;
  if (shouldHideSourcesSection({ sourceTypes, sources })) return null;

  return (
    <Card>
      <CardHeader>
        <CardHeaderRow>
          <div>
            <CardTitle>Sources</CardTitle>
            <CardDescription>
              Pluggable sources that ingest telemetry into this stream, whether
              pushed to an endpoint, pulled on a schedule, received on a webhook,
              or accepted by a listener.
            </CardDescription>
          </div>
          {canCreate && sourceTypes.length > 0 && (
            <Button onClick={openCreate}>
              <Plus className="size-4" />
              New source
            </Button>
          )}
        </CardHeaderRow>
      </CardHeader>
      <CardContent>
        {sources.length === 0 ? (
          <EmptyState
            icon={<Antenna className="h-6 w-6" />}
            title={emptyStateTitle({ resource: "sources", scope: sourcesRead.scope })}
            description="Create a source to push, pull, or receive telemetry into this stream."
            actions={
              canCreate && sourceTypes.length > 0 ? (
                <Button onClick={openCreate}>
                  <Plus className="size-4" />
                  New source
                </Button>
              ) : undefined
            }
          />
        ) : (
          <SourceInstanceList
            sources={sources}
            typeIndex={typeIndex}
            canManage={canAccess}
            canOperate={canOperate}
          />
        )}
      </CardContent>
    </Card>
  );
}
