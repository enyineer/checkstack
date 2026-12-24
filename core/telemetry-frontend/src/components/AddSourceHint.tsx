import { useLocation, useNavigate } from "react-router";
import { Antenna, Plus } from "lucide-react";
import { accessApiRef, readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import {
  STREAM_KIND_WORDS,
  TelemetryApi,
  type TelemetrySignal,
} from "@checkstack/telemetry-common";
import { Button, EmptyState } from "@checkstack/ui";
import { sourceCreateHref } from "../lib/source-editor.logic";

export interface AddSourceHintProps {
  /** What the stream keeps. */
  signal: TelemetrySignal;
  streamId: string;
}

/**
 * The next step on the page of a stream nothing sends to yet: "New source".
 * It shows to a caller who may add one, and says when they may not see them all.
 */
export function AddSourceHint({ signal, streamId }: AddSourceHintProps) {
  const client = usePluginClient(TelemetryApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const location = useLocation();
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    TelemetryApi.contract.createSource,
  );
  // false-all-clear-safe: a failed read shows nothing here, never "No source".
  const sources = client.listSources.useGatedQuery({ streamId, signal });
  if (!canCreate || sources.state !== "ready") return null;
  if ((readyData(sources)?.sources.length ?? 0) > 0) return null;

  const { data, singular } = STREAM_KIND_WORDS[signal];
  return (
    <EmptyState
      icon={<Antenna className="h-8 w-8" />}
      title={
        sources.scope === "all"
          ? "No source sends to this stream yet"
          : "No source you can see sends to this stream"
      }
      description={`Create a source that sends ${data} to this ${singular}.`}
      actions={
        <Button
          onClick={() =>
            void navigate(
              sourceCreateHref({
                signal,
                streamId,
                returnTo: `${location.pathname}${location.search}`,
              }),
            )
          }
        >
          <Plus className="size-4" />
          New source
        </Button>
      }
    />
  );
}
