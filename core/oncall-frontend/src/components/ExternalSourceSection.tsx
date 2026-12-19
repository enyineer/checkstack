import React from "react";
import { Link } from "react-router";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { integrationRoutes } from "@checkstack/integration-common";
import {
  Alert,
  AlertDescription,
  FormError,
  Label,
  LoadingSpinner,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { OncallApi } from "../api";
import { useScheduleProviders } from "../hooks";
import {
  NATIVE_PROVIDER,
  changeSource,
  externalSourceAnchors,
  isExternalSource,
  providerLabel,
  type ExternalSourceDraft,
} from "../external-source.logic";

const connectionsHref = resolveRoute(integrationRoutes.routes.list);

/**
 * Where a NEW schedule's rotation lives: built here, or mirrored from an
 * external provider such as GoAlert (a connection, then one of its schedules).
 * The connection is an integration connection (credentials stay there).
 */
export const ExternalSourceSection: React.FC<{
  source: ExternalSourceDraft;
  onChange: (source: ExternalSourceDraft) => void;
  /** Called with the picked schedule's name so the editor can default the name. */
  onSchedulePicked?: (name: string) => void;
  error?: string;
  /**
   * Offer "Build it here". False when editing a mirrored schedule: it can move
   * to another provider, but not become a built-in rotation.
   */
  allowNative?: boolean;
}> = ({ source, onChange, onSchedulePicked, error, allowNative = true }) => {
  const client = usePluginClient(OncallApi);
  const providers = useScheduleProviders();
  const external = isExternalSource({ source });
  const label = providerLabel({ providerId: source.providerId, providers });

  const connectionsRead = client.listProviderConnections.useGatedQuery(
    { providerId: source.providerId },
    { enabled: external },
  );
  const connections = readyData(connectionsRead) ?? [];
  const schedulesRead = client.listProviderSchedules.useGatedQuery(
    { providerId: source.providerId, connectionId: source.connectionId ?? "" },
    { enabled: external && !!source.connectionId, retry: false },
  );
  const schedules = readyData(schedulesRead) ?? [];

  return (
    <div className="space-y-4">
      <SegmentedControl
        ariaLabel="Where the rotation lives"
        value={source.providerId}
        onValueChange={(providerId) =>
          onChange(changeSource({ source, patch: { providerId } }))
        }
        options={[
          ...(allowNative
            ? [{ value: NATIVE_PROVIDER, label: "Build it here" }]
            : []),
          ...providers
            .filter((p) => p.kind === "external" && p.capabilities.shifts)
            .map((p) => ({
              value: p.id,
              label: `Mirror ${p.label}`,
            })),
        ]}
      />
      {external ? (
        <>
          <p className="text-sm text-muted-foreground">
            The rotation stays in {label}; Checkstack reads who is on call from
            it and pages those people. People are matched to Checkstack users by
            verified email.
          </p>
          <div className="grid gap-2 sm:max-w-md">
            <Label htmlFor={externalSourceAnchors.connection} required>
              {label} connection
            </Label>
            <Select
              value={source.connectionId ?? ""}
              onValueChange={(connectionId) =>
                onChange(changeSource({ source, patch: { connectionId } }))
              }
            >
              <SelectTrigger
                id={externalSourceAnchors.connection}
                aria-label={`${label} connection`}
              >
                <SelectValue placeholder={`Pick a ${label} connection`} />
              </SelectTrigger>
              <SelectContent>
                {connections.map((connection) => (
                  <SelectItem key={connection.id} value={connection.id}>
                    {connection.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {connectionsRead.state === "ready" && connections.length === 0 && (
              <Alert variant="info">
                <AlertDescription>
                  There is no {label} connection yet. Add one under{" "}
                  <Link
                    to={connectionsHref}
                    className="underline underline-offset-2"
                  >
                    Settings, Integrations
                  </Link>{" "}
                  (URL and credentials), then come back.
                </AlertDescription>
              </Alert>
            )}
          </div>
          {source.connectionId && (
            <div className="grid gap-2 sm:max-w-md">
              <Label htmlFor={externalSourceAnchors.schedule} required>
                {label} schedule
              </Label>
              {schedulesRead.state === "loading" ? (
                <LoadingSpinner />
              ) : schedulesRead.state === "error" ? (
                <Alert variant="error">
                  <AlertDescription>
                    {extractErrorMessage(
                      schedulesRead.error,
                      `Could not read the schedules from ${label}.`,
                    )}
                  </AlertDescription>
                </Alert>
              ) : (
                <Select
                  value={source.externalScheduleId ?? ""}
                  onValueChange={(externalScheduleId) => {
                    const picked = schedules.find(
                      (s) => s.id === externalScheduleId,
                    );
                    onChange({
                      ...source,
                      externalScheduleId,
                      externalScheduleName: picked?.name ?? null,
                    });
                    if (picked) onSchedulePicked?.(picked.name);
                  }}
                >
                  <SelectTrigger
                    id={externalSourceAnchors.schedule}
                    aria-label={`${label} schedule`}
                  >
                    <SelectValue placeholder={`Pick a ${label} schedule`} />
                  </SelectTrigger>
                  <SelectContent>
                    {schedules.map((schedule) => (
                      <SelectItem key={schedule.id} value={schedule.id}>
                        {schedule.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Define the rotation in layers below. To read a rotation someone else
          maintains instead, pick one of the Mirror options.
        </p>
      )}
      <FormError>{error}</FormError>
    </div>
  );
};
