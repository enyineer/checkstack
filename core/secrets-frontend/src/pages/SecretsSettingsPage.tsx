import React from "react";
import { useSearchParams } from "react-router";
import { Plus } from "lucide-react";
import {
  accessApiRef,
  useApi,
  usePluginClient,
  useSettingsSectionShown,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  SecretsApi,
  secretsAccess,
  secretsResourceTypes,
  type SecretListItem,
} from "@checkstack/secrets-common";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Input,
  LoadingSpinner,
  SettingsPageLayout,
  SettingsSection,
  cn,
  useToast,
  toastError,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import {
  teamCreateErrorMessage,
  useResourcesManagedBy,
} from "@checkstack/auth-frontend";
import { StorageStatusStrip } from "../components/StorageStatusStrip";
import { SecretsTable } from "../components/SecretsTable";
import {
  AddSecretDialog,
  DeleteSecretDialog,
  RotateSecretDialog,
  RotationPolicyDialog,
} from "../components/SecretDialogs";
import {
  filterFromSearch,
  filterOptions,
  filterSecrets,
  groupUsageBySecret,
  isDeleteConflict,
  usageFor,
  type SecretFilter,
} from "../components/secrets.logic";

const SettingsContent: React.FC = () => {
  const client = usePluginClient(SecretsApi);
  const accessApi = useApi(accessApiRef);
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const showList = useSettingsSectionShown("list");
  const showStorage = useSettingsSectionShown("storage");

  const secretsQuery = client.listSecrets.useQuery();
  const usageQuery = client.getSecretUsage.useQuery({});
  // gcTime:0: this config seeds the Change storage drawer's editable form once
  // via useInitOnceForKey; drop the cache on unmount so a warm cache cannot
  // race the one-shot seed on reopen (see query-invalidation docs).
  const backendQuery = client.getBackendConfig.useQuery(undefined, {
    gcTime: 0,
  });

  const secrets = React.useMemo(
    () => secretsQuery.data ?? [],
    [secretsQuery.data],
  );
  const names = React.useMemo(() => secrets.map((s) => s.name), [secrets]);
  const grouped = React.useMemo(
    () => groupUsageBySecret({ usage: usageQuery.data }),
    [usageQuery.data],
  );
  const inaccessibleSources = usageQuery.data?.inaccessibleSources ?? [];

  const { hasGlobal, canAccess } = accessApi.useResourceAccess({
    accessRule: secretsAccess.secret.manage,
    objectType: secretsResourceTypes.secret,
    resourceIds: names,
  });
  const owners = useResourcesManagedBy({
    resourceType: secretsResourceTypes.secret,
    resourceIds: names,
  });

  const [filter, setFilter] = React.useState<SecretFilter>(() =>
    filterFromSearch({ search: searchParams }),
  );
  const [query, setQuery] = React.useState("");
  const [addOpen, setAddOpen] = React.useState(false);
  const [addError, setAddError] = React.useState<string | null>(null);
  const [ownerError, setOwnerError] = React.useState<string | null>(null);
  const [rotateName, setRotateName] = React.useState<string | null>(null);
  const [policyTarget, setPolicyTarget] = React.useState<SecretListItem | null>(
    null,
  );
  const [deleteName, setDeleteName] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState<string | null>(null);

  const createMutation = client.createSecret.useGatedMutation({
    onSuccess: ({ name }) => {
      setAddOpen(false);
      toast.success(`Added ${name}`);
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) {
        setOwnerError(inline);
        return;
      }
      setAddError(extractErrorMessage(error));
    },
  });
  const setMutation = client.setSecret.useMutation({
    onSuccess: ({ name }) => {
      setRotateName(null);
      toast.success(`Rotated ${name}`);
    },
    onError: (error) => toastError(toast, "Failed to rotate secret", error),
  });
  const markRotated = client.markSecretRotated.useMutation({
    onSuccess: () => toast.success("Marked as rotated"),
    onError: (error) => toastError(toast, "Failed to mark rotated", error),
  });
  const policyMutation = client.updateSecretPolicy.useMutation({
    onSuccess: () => setPolicyTarget(null),
    onError: (error) => toastError(toast, "Failed to save policy", error),
  });
  const deleteMutation = client.deleteSecret.useMutation({
    onSuccess: () => {
      setDeleteName(null);
      setConflict(null);
    },
    onError: (error) => {
      if (isDeleteConflict({ error })) {
        setConflict(extractErrorMessage(error));
        return;
      }
      toastError(toast, "Failed to delete secret", error);
    },
  });

  const backend = backendQuery.data;
  // Read-through backends (Vault) reject value writes. Default to writable
  // while the config loads so the local backend never flickers read-only.
  const writable = backend?.writable ?? true;
  const options = filterOptions({
    usage: usageQuery.data,
    secrets,
    grouped,
    inaccessibleSources,
  });
  const visible = filterSecrets({
    secrets,
    grouped,
    inaccessibleSources,
    filter,
    query,
  });
  const deleteUsage = usageFor({ grouped, name: deleteName ?? "" });

  const addButton =
    showList && writable && createMutation.allowed ? (
      <Button
        type="button"
        onClick={() => {
          setAddError(null);
          setOwnerError(null);
          setAddOpen(true);
        }}
      >
        <Plus className="h-4 w-4" />
        Add secret
      </Button>
    ) : undefined;

  return (
    <SettingsPageLayout
      title="Secrets"
      actions={addButton}
      loading={secretsQuery.isLoading}
    >
      <div className="space-y-4">
        {showStorage && (
          <StorageStatusStrip
            config={backend}
            onError={(message) => {
              if (message) toast.error(message);
            }}
          />
        )}

        {showList && (
          <SettingsSection
            id="list"
            title="Secrets"
            description="Every secret with where it is used, its owner team and its rotation state. Values are never shown."
          >
            {!writable && (
              <Alert className="mb-4">
                <AlertTitle>This backend is read-through</AlertTitle>
                <AlertDescription>
                  Manage secret values in the external store (for example
                  Vault). Record a rotation here with Mark rotated so the
                  rotation status stays accurate.
                </AlertDescription>
              </Alert>
            )}
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Input
                aria-label="Filter secrets by name"
                placeholder="Filter by name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-8 w-48"
              />
              <div
                role="group"
                aria-label="Filter secrets"
                className="flex flex-wrap gap-1"
              >
                {options.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={filter === option.id}
                    onClick={() => setFilter(option.id)}
                    className={cn(
                      "h-7 rounded border border-border px-2 text-xs",
                      filter === option.id
                        ? "bg-inset font-semibold text-foreground"
                        : "bg-card text-muted-foreground hover:bg-hover",
                    )}
                  >
                    {option.label}{" "}
                    <span className="font-mono text-xs tabular-nums">
                      {option.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            {secretsQuery.isLoading ? (
              <LoadingSpinner />
            ) : visible.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {secrets.length === 0
                  ? writable
                    ? "No secrets yet. Add one to reference it as ${{ secrets.NAME }}."
                    : "No indexed secrets yet."
                  : "No secrets match this filter."}
              </p>
            ) : (
              <SecretsTable
                secrets={visible}
                grouped={grouped}
                inaccessibleSources={inaccessibleSources}
                usageLoading={usageQuery.isLoading}
                writable={writable}
                canManage={canAccess}
                ownership={owners.getOwnership}
                showOwner={owners.canReadTeams}
                actions={{
                  onRotate: setRotateName,
                  onMarkRotated: (name) => markRotated.mutate({ name }),
                  onEditPolicy: setPolicyTarget,
                  onDelete: (name) => {
                    setConflict(null);
                    setDeleteName(name);
                  },
                }}
              />
            )}
            <p className="mt-3 text-sm text-muted-foreground">
              Values are never shown here. Rotating a secret updates every place
              listed under Used by.
            </p>
          </SettingsSection>
        )}
      </div>

      <AddSecretDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        allowGlobal={hasGlobal}
        saving={createMutation.isPending}
        error={addError}
        ownerError={ownerError}
        onSubmit={(input) => {
          setAddError(null);
          setOwnerError(null);
          createMutation.mutate(input);
        }}
      />
      <RotateSecretDialog
        name={rotateName}
        usedByCount={
          usageFor({ grouped, name: rotateName ?? "" }).references.length +
          usageFor({ grouped, name: rotateName ?? "" }).hidden
        }
        saving={setMutation.isPending}
        onClose={() => setRotateName(null)}
        onSubmit={(value) => {
          if (rotateName) setMutation.mutate({ name: rotateName, value });
        }}
      />
      <RotationPolicyDialog
        name={policyTarget?.name ?? null}
        current={policyTarget?.rotateEveryDays ?? null}
        saving={policyMutation.isPending}
        onClose={() => setPolicyTarget(null)}
        onSubmit={(rotateEveryDays) => {
          if (policyTarget) {
            policyMutation.mutate({ name: policyTarget.name, rotateEveryDays });
          }
        }}
      />
      <DeleteSecretDialog
        name={deleteName}
        references={deleteUsage.references}
        hidden={deleteUsage.hidden}
        conflictMessage={conflict}
        deleting={deleteMutation.isPending}
        onClose={() => {
          setDeleteName(null);
          setConflict(null);
        }}
        onDelete={(force) => {
          if (deleteName) deleteMutation.mutate({ name: deleteName, force });
        }}
      />
    </SettingsPageLayout>
  );
};

/**
 * Settings > Organization > Secrets: the secret list (used by, owner team,
 * rotation, rotate / mark rotated / policy / delete with usage conflicts)
 * and the storage backend. Values are write-only and never displayed.
 */
export const SecretsSettingsPage = wrapInSuspense(SettingsContent);
