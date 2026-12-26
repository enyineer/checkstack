import React, { useMemo, useState } from "react";
import { Share2 } from "lucide-react";
import {
  readyData,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { userFacingErrorText, doneText, CHANGES_SAVED } from "@checkstack/common";
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  FormError,
  Input,
  Label,
  PageLayout,
  QueryBoundary,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsLink,
  useConfirm,
  type ListColumns,
  IdText,
  FormGrid,
  FormRow,
} from "@checkstack/ui";
import { integrationSettingsPage } from "@checkstack/integration-common";
import type { PagingSyncTarget } from "@checkstack/oncall-common";
import { OncallApi } from "../api";
import {
  changeDraftConnection,
  changeDraftProvider,
  describeTarget,
  emptyTargetDraft,
  syncProviderLabel,
  targetDraftIssues,
  type TargetDraft,
} from "../paging-sync.logic";

const NO_SERVICE = "__default__";

const NewTargetForm: React.FC = () => {
  const client = usePluginClient(OncallApi);
  const [draft, setDraft] = useState<TargetDraft>(emptyTargetDraft);
  const providers =
    readyData(client.listPagingSyncProviders.useGatedQuery({})) ?? [];
  const provider = providers.find((p) => p.id === draft.providerId);
  const connectionsRead = client.listPagingSyncConnections.useGatedQuery(
    { providerId: draft.providerId },
    { enabled: !!draft.providerId },
  );
  const connections = readyData(connectionsRead) ?? [];
  const servicesRead = client.listPagingSyncServices.useGatedQuery(
    { providerId: draft.providerId, connectionId: draft.connectionId },
    {
      enabled: !!provider?.capabilities.services && !!draft.connectionId,
      retry: false,
    },
  );
  const services = readyData(servicesRead) ?? [];
  const create = client.createPagingSyncTarget.useGatedMutation({
    toast: { ok: doneText({ thing: "Synced tool", done: "added" }), fail: "Could not add the synced tool" },
    onSuccess: () => setDraft(emptyTargetDraft()),
  });
  const test = client.testPagingSyncConnection.useGatedMutation({});
  const issues = targetDraftIssues({ draft });

  return (
    <form noValidate
      className="space-y-4 rounded-md border border-border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (issues.length > 0) return;
        create.mutate({
          name: draft.name.trim(),
          providerId: draft.providerId,
          connectionId: draft.connectionId,
          externalServiceId: draft.externalServiceId || null,
          enabled: true,
        });
      }}
    >
      <h2 className="text-base font-semibold">
        Send on-call alerts to another tool
      </h2>
      <FormGrid>
        <FormRow
          label="Tool"
          htmlFor="ps-provider"
          required
          hint={provider?.description}
        >
          <Select
            value={draft.providerId}
            onValueChange={(providerId) =>
              setDraft(changeDraftProvider({ draft, providerId }))
            }
          >
            <SelectTrigger id="ps-provider" aria-label="Tool">
              <SelectValue placeholder="Choose a tool, such as PagerDuty or Opsgenie" />
            </SelectTrigger>
            <SelectContent>
              {providers.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormRow>
        <FormRow
          label="Connection"
          htmlFor="ps-connection"
          required
          hint={
            connectionsRead.state === "ready" && connections.length === 0
              ? (
                <>
                  There is no connection for this tool yet. Add one in{" "}
                  <SettingsLink page={integrationSettingsPage} />.
                </>
              )
              : undefined
          }
        >
          <Select
            value={draft.connectionId}
            onValueChange={(connectionId) =>
              setDraft(changeDraftConnection({ draft, connectionId }))
            }
            disabled={!draft.providerId}
          >
            <SelectTrigger id="ps-connection" aria-label="Connection">
              <SelectValue placeholder="Choose a connection" />
            </SelectTrigger>
            <SelectContent>
              {connections.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormRow>
        {provider?.capabilities.services && draft.connectionId && (
          <FormRow label="Service" htmlFor="ps-service">
            {servicesRead.state === "error" ? (
              <Alert tone="danger">
                <AlertDescription>
                  {userFacingErrorText({
                    error: servicesRead.error,
                    fallback: "Could not read the services.",
                  })}
                </AlertDescription>
              </Alert>
            ) : (
              <Select
                value={draft.externalServiceId || NO_SERVICE}
                onValueChange={(value) =>
                  setDraft({
                    ...draft,
                    externalServiceId: value === NO_SERVICE ? "" : value,
                  })
                }
              >
                <SelectTrigger id="ps-service" aria-label="Service">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_SERVICE}>
                    The tool's default
                  </SelectItem>
                  {services.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormRow>
        )}
        <FormRow label="Name" htmlFor="ps-name" required>
          <Input
            id="ps-name"
            value={draft.name}
            maxLength={100}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
          />
        </FormRow>
      </FormGrid>
      {test.data && (
        <Alert tone={test.data.ok ? "info" : "danger"}>
          <AlertDescription>{test.data.message}</AlertDescription>
        </Alert>
      )}
      <FormError>
        {create.error
          ? userFacingErrorText({
              error: create.error,
              fallback: "Could not add the synced tool.",
            })
          : undefined}
      </FormError>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={issues.length > 0 || create.isPending || !create.allowed}
        >
          Add tool
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={!draft.providerId || !draft.connectionId || test.isPending}
          onClick={() =>
            test.mutate({
              providerId: draft.providerId,
              connectionId: draft.connectionId,
            })
          }
        >
          Test connection
        </Button>
        {issues[0] && (
          <p className="self-center text-xs text-muted-foreground">
            {issues[0]}
          </p>
        )}
      </div>
    </form>
  );
};

const PagingSyncPageContent: React.FC = () => {
  const client = usePluginClient(OncallApi);
  const confirm = useConfirm();
  const read = client.listPagingSyncTargets.useGatedQuery({});
  const targets = useMemo(() => readyData(read) ?? [], [read]);
  const providers =
    readyData(client.listPagingSyncProviders.useGatedQuery({})) ?? [];
  const update = client.updatePagingSyncTarget.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the synced tool" },
  });
  const remove = client.deletePagingSyncTarget.useGatedMutation({
    toast: { ok: doneText({ thing: "Synced tool", done: "deleted" }), fail: "Could not delete the synced tool" },
  });

  const requestDelete = async (target: PagingSyncTarget) => {
    const ok = await confirm.confirmDelete({
      type: "synced tool",
      name: `the sync with ${describeTarget({ target, providers })}`,
      loses:
        "On-call alerts are no longer sent there, and those still waiting are dropped. Incidents already created there stay.",
    });
    if (ok) remove.mutate({ id: target.id });
  };

  const columns: ListColumns<PagingSyncTarget> = {
    name: { text: (t) => t.name },
    facts: [
      {
        id: "provider",
        header: "Tool",
        priority: "high",
        card: true,
        width: "14rem",
        sortValue: (t) =>
          syncProviderLabel({ providerId: t.providerId, providers }),
        cell: (t) => (
          <>
            {syncProviderLabel({ providerId: t.providerId, providers })}
            {t.externalServiceId && (
              <>
                , service <IdText value={t.externalServiceId} />
              </>
            )}
          </>
        ),
      },
      {
        id: "enabled",
        header: "Sends alerts",
        priority: "high",
        card: true,
        cell: (t) => (
          <Label className="flex items-center gap-2 text-sm font-normal leading-normal">
            <Checkbox
              checked={t.enabled}
              aria-label={`Send on-call alerts to ${t.name}`}
              onCheckedChange={(enabled) => update.mutate({ id: t.id, enabled })}
            />
            {t.enabled ? "On" : "Off"}
          </Label>
        ),
      },
    ],
    actions: (t) => ({
      primary: { kind: "delete", onClick: () => void requestDelete(t) },
    }),
  };

  return (
    <PageLayout
      title="Sync with other tools"
      subtitle="Send every on-call alert to another tool as well. Acknowledging it there counts here too."
    >
      <div className="space-y-6">
        <QueryBoundary
          query={read}
          resource="the synced tools"
          kind="table"
        >
          {() => (
            <DataTable
              noun={{ singular: "synced tool", plural: "synced tools" }}
              data={targets}
              columns={columns}
              getRowId={(t) => t.id}
              emptyState={
                <EmptyState
                  icon={<Share2 className="size-10" />}
                  title="No synced tools yet"
                  description="Use the form below to open an incident in PagerDuty, Opsgenie or another tool whenever an on-call alert opens, and to acknowledge it in both places."
                />
              }
            />
          )}
        </QueryBoundary>
        <NewTargetForm />
      </div>
    </PageLayout>
  );
};

export const PagingSyncPage = wrapInSuspense(PagingSyncPageContent);
