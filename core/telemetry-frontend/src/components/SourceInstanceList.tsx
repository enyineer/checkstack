import { useLocation } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  Badge,
  Panel,
  RowActionCluster,
  Toggle,
  useConfirm,
  DynamicIcon,
  formatRelativeTime,
} from "@checkstack/ui";
import { type LucideIconName, doneText } from "@checkstack/common";
import {
  TelemetryApi,
  type SourceTypeDescriptor,
  type TelemetrySource,
} from "@checkstack/telemetry-common";
import { isPullType, isPushType } from "../lib/source-form.logic";
import {
  derivePushLiveness,
  deriveSourceHealth,
} from "../lib/source-health.logic";
import { ingestModeLabels, sourceEditHref } from "../lib/source-editor.logic";
import { SourceStatus } from "./SourceStatus";
import { TestConnectionButton } from "./TestConnectionButton";
import { useReplaceSourceSecret } from "./useReplaceSourceSecret";

export interface SourceInstanceListProps {
  sources: TelemetrySource[];
  /** Descriptors by qualified id, for per-row type display and config editing. */
  typeIndex: Map<string, SourceTypeDescriptor>;
  /** Per-row manage verdict (ReBAC-aware), from the parent's useResourceAccess. */
  canManage: (id: string) => boolean;
  /** Per-row operate verdict (test the connection), same source as `canManage`. */
  canOperate: (id: string) => boolean;
}

/**
 * List of a stream's bound source instances. Each row shows the source's name,
 * its type (icon + display name), whether it works, an on/off toggle, and the
 * edit action with the rest behind "..." (replace its token or secret, delete). Push types show a "last received" liveness hint instead of the
 * run timestamp. Pull types expose an inline "Test connection" that reuses the
 * instance's stored secrets (operate level). Edits are gated on the per-row
 * manage verdict; replacing a secret is an administrator's right.
 */
export function SourceInstanceList({
  sources,
  typeIndex,
  canManage,
  canOperate,
}: SourceInstanceListProps) {
  const client = usePluginClient(TelemetryApi);
  const { replaceActions, dialog: secretDialog } = useReplaceSourceSecret();
  const location = useLocation();
  const confirm = useConfirm();

  const toggleMutation = client.updateSource.useMutation({
    toast: { fail: "Could not update the source" },
  });

  const deleteMutation = client.deleteSource.useMutation({
    toast: { ok: doneText({ thing: "Source", done: "deleted" }), fail: "Could not delete the source" },
  });
  const requestDelete = async (source: TelemetrySource) => {
    const confirmed = await confirm.confirmDelete({
      type: "source",
      name: source.name,
      loses: "Checkstack stops receiving data from it.",
    });
    if (confirmed) deleteMutation.mutate({ id: source.id });
  };

  return (
    <>
    <ul className="space-y-2">
      {sources.map((source) => {
        const descriptor = typeIndex.get(source.sourceTypeId);
        const manageable = canManage(source.id);
        const health = deriveSourceHealth(source);
        const push = descriptor ? isPushType(descriptor) : false;
        const liveness = push ? derivePushLiveness(source) : null;
        return (
          <Panel as="li" key={source.id} className="space-y-3">
            {/* On a phone the actions go below, or they leave no room for the name. */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-surface-inset text-foreground">
                  <DynamicIcon
                    // `icon` is a free-form string from the descriptor; bridge
                    // it to the lucide name type as other catalogs do.
                    name={
                      (descriptor?.icon as LucideIconName | undefined) ??
                      undefined
                    }
                    className="size-5"
                  />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">
                      {source.name}
                    </span>
                    {descriptor && (
                      <Badge variant="secondary">
                        {descriptor.displayName}
                      </Badge>
                    )}
                    {descriptor &&
                      ingestModeLabels(descriptor).map((label) => (
                        <Badge key={label} variant="outline">
                          {label}
                        </Badge>
                      ))}
                  </div>
                  {source.description && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {source.description}
                    </p>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <SourceStatus source={source} />
                    {liveness ? (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {liveness.received && liveness.receivedAt
                          ? `Last received ${formatRelativeTime(liveness.receivedAt)}`
                          : "Nothing received yet"}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        Last activity {formatRelativeTime(health.timeAt)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <RowActionCluster
                name={source.name}
                set={{
                  ...(manageable && descriptor
                    ? {
                        primary: {
                          kind: "edit",
                          to: sourceEditHref({
                            sourceId: source.id,
                            returnTo: `${location.pathname}${location.search}`,
                          }),
                        },
                      }
                    : {}),
                  more: [
                    ...(descriptor ? replaceActions({ source, descriptor }) : []),
                    ...(manageable
                      ? [{ kind: "delete" as const, onClick: () => void requestDelete(source) }]
                      : []),
                  ],
                  controls: manageable ? (
                    <Toggle
                      ariaLabel={`Receive data from ${source.name}`}
                      checked={source.enabled}
                      disabled={toggleMutation.isPending}
                      onCheckedChange={(checked) =>
                        toggleMutation.mutate({ id: source.id, body: { enabled: checked } })
                      }
                    />
                  ) : undefined,
                }}
              />
            </div>

            {canOperate(source.id) && descriptor && isPullType(descriptor) && (
              <TestConnectionButton
                sourceTypeId={source.sourceTypeId}
                config={source.config}
                sourceId={source.id}
              />
            )}
          </Panel>
        );
      })}

    </ul>
    {secretDialog}
    </>
  );
}
