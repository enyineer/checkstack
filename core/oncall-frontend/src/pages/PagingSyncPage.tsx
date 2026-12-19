import React, { useMemo, useState } from "react";
import { Share2, Trash } from "lucide-react";
import {
  readyData,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { extractErrorMessage } from "@checkstack/common";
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
  ListEmptyState,
  LoadingSpinner,
  PageLayout,
  QueryBoundary,
  RowAction,
  RowActions,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useConfirm,
  type DataTableColumn,
  IdText,
} from "@checkstack/ui";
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
    toast: { ok: "Target added", fail: "Failed to add the target" },
    onSuccess: () => setDraft(emptyTargetDraft()),
  });
  const test = client.testPagingSyncConnection.useGatedMutation({});
  const issues = targetDraftIssues({ draft });

  return (
    <form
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
        Mirror pages to an incident system
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="ps-provider" required>
            Incident system
          </Label>
          <Select
            value={draft.providerId}
            onValueChange={(providerId) =>
              setDraft(changeDraftProvider({ draft, providerId }))
            }
          >
            <SelectTrigger id="ps-provider" aria-label="Incident system">
              <SelectValue placeholder="Pick a system" />
            </SelectTrigger>
            <SelectContent>
              {providers.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {provider?.description && (
            <p className="text-xs text-muted-foreground">
              {provider.description}
            </p>
          )}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="ps-connection" required>
            Connection
          </Label>
          <Select
            value={draft.connectionId}
            onValueChange={(connectionId) =>
              setDraft(changeDraftConnection({ draft, connectionId }))
            }
            disabled={!draft.providerId}
          >
            <SelectTrigger id="ps-connection" aria-label="Connection">
              <SelectValue placeholder="Pick a connection" />
            </SelectTrigger>
            <SelectContent>
              {connections.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {connectionsRead.state === "ready" && connections.length === 0 && (
            <p className="text-xs text-muted-foreground">
              There is no connection for this system yet. Add one under
              Settings, Integrations.
            </p>
          )}
        </div>
        {provider?.capabilities.services && draft.connectionId && (
          <div className="grid gap-2">
            <Label htmlFor="ps-service">Service</Label>
            {servicesRead.state === "error" ? (
              <Alert variant="error">
                <AlertDescription>
                  {extractErrorMessage(
                    servicesRead.error,
                    "Could not read the services.",
                  )}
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
                    The provider's default
                  </SelectItem>
                  {services.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor="ps-name" required>
            Name
          </Label>
          <Input
            id="ps-name"
            value={draft.name}
            maxLength={100}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
          />
        </div>
      </div>
      {test.data && (
        <Alert variant={test.data.ok ? "info" : "error"}>
          <AlertDescription>{test.data.message}</AlertDescription>
        </Alert>
      )}
      <FormError>
        {create.error
          ? extractErrorMessage(create.error, "Could not add the target.")
          : undefined}
      </FormError>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={issues.length > 0 || create.isPending || !create.allowed}
        >
          Add target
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
    toast: { ok: "Target updated", fail: "Failed to update the target" },
  });
  const remove = client.deletePagingSyncTarget.useGatedMutation({
    toast: { ok: "Target removed", fail: "Failed to remove the target" },
  });

  const requestDelete = async (target: PagingSyncTarget) => {
    const ok = await confirm({
      title: "Remove paging-sync target",
      description: `Stop mirroring pages to ${describeTarget({ target, providers })}? Deliveries still waiting are dropped. Incidents already created there stay.`,
      confirmLabel: "Remove",
      variant: "danger",
    });
    if (ok) remove.mutate({ id: target.id });
  };

  const columns: DataTableColumn<PagingSyncTarget>[] = [
    {
      id: "name",
      header: "Target",
      sortValue: (t) => t.name,
      searchValue: (t) => t.name,
      cell: (t) => <span className="font-medium">{t.name}</span>,
    },
    {
      id: "provider",
      header: "Incident system",
      sortValue: (t) =>
        syncProviderLabel({ providerId: t.providerId, providers }),
      cell: (t) => (
        <span className="text-sm">
          {syncProviderLabel({ providerId: t.providerId, providers })}
          {t.externalServiceId && (
            <>
              , service <IdText value={t.externalServiceId} />
            </>
          )}
        </span>
      ),
    },
    {
      id: "enabled",
      header: "Mirroring",
      cell: (t) => (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={t.enabled}
            aria-label={`Mirror pages to ${t.name}`}
            onCheckedChange={(enabled) => update.mutate({ id: t.id, enabled })}
          />
          {t.enabled ? "On" : "Paused"}
        </label>
      ),
    },
    {
      id: "actions",
      header: "",
      width: "6rem",
      cell: (t) => (
        <RowActions>
          <RowAction
            icon={Trash}
            label={`Remove ${t.name}`}
            tone="destructive"
            onClick={() => void requestDelete(t)}
          />
        </RowActions>
      ),
    },
  ];

  return (
    <PageLayout
      title="Paging sync"
      subtitle="Mirror every on-call page to an external incident system and take its acknowledgements back"
    >
      <div className="space-y-6">
        <QueryBoundary
          query={read}
          resource="paging-sync targets"
          loading={
            <div className="flex justify-center p-12">
              <LoadingSpinner />
            </div>
          }
        >
          {() => (
            <DataTable
              data={targets}
              columns={columns}
              getRowId={(t) => t.id}
              searchPlaceholder="Search targets..."
              emptyState={
                <EmptyState
                  icon={<Share2 className="size-10" />}
                  title="No paging-sync targets yet"
                  description="Add a target to open an incident in PagerDuty, Opsgenie or another system whenever a page opens, and to acknowledge it in both places."
                />
              }
              noResultsState={
                <ListEmptyState
                  resource="targets"
                  description="No targets match your search."
                />
              }
              renderMobileCard={(t) => (
                <div className="rounded-md border border-border bg-card p-3">
                  <span className="font-medium">{t.name}</span>
                </div>
              )}
            />
          )}
        </QueryBoundary>
        <NewTargetForm />
      </div>
    </PageLayout>
  );
};

export const PagingSyncPage = wrapInSuspense(PagingSyncPageContent);
