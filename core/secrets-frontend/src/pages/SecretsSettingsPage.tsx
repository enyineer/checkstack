import React from "react";
import { useSearchParams } from "react-router";
import { Plus } from "lucide-react";
import {
  accessApiRef,
  readyData,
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
  EmptyState,
  Input,
  LoadingSpinner,
  QueryErrorState,
  SettingsPageLayout,
  SettingsSection,
  cn,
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

/**
 * Stands in for the usage read when it failed or is denied: a source that
 * could not be read, so the "Not used" verdict is never drawn from no data.
 */
const UNREAD_USAGE_SOURCE = "usage";

const SettingsContent: React.FC = () => {
  const client = usePluginClient(SecretsApi);
  const accessApi = useApi(accessApiRef);
  const [searchParams] = useSearchParams();
  const showList = useSettingsSectionShown("list");
  const showStorage = useSettingsSectionShown("storage");

  const secretsQuery = client.listSecrets.useGatedQuery();
  const usageQuery = client.getSecretUsage.useGatedQuery({});
  // gcTime:0: the storage strip must show the backend and check as saved right
  // after the setup page returns here, never a cached pre-save copy (see
  // query-invalidation docs).
  const backendQuery = client.getBackendConfig.useGatedQuery(undefined, {
    gcTime: 0,
  });

  // The list below renders the read's error / denied states before any empty
  // text; this fallback only feeds the filters and access lookups.
  const readySecrets = readyData(secretsQuery);
  const secrets = React.useMemo(() => readySecrets ?? [], [readySecrets]);
  const names = React.useMemo(() => secrets.map((s) => s.name), [secrets]);
  const usage = readyData(usageQuery);
  const grouped = React.useMemo(() => groupUsageBySecret({ usage }), [usage]);
  // A usage read that failed or is denied is NOT "used nowhere": count it as a
  // source that could not be read, so no secret is marked "Not used".
  const inaccessibleSources = usage
    ? usage.inaccessibleSources
    : usageQuery.state === "loading"
      ? []
      : [UNREAD_USAGE_SOURCE];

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
    toast: { ok: ({ name }) => `Added ${name}` },
    onSuccess: () => {
      setAddOpen(false);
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
  // Rotate and policy failures show inline in their dialog, not as a toast.
  const setMutation = client.setSecret.useMutation({
    toast: { ok: ({ name }) => `Rotated ${name}` },
    onSuccess: () => {
      setRotateName(null);
    },
  });
  const markRotated = client.markSecretRotated.useMutation({
    toast: { ok: "Marked as rotated", fail: "Failed to mark rotated" },
  });
  const policyMutation = client.updateSecretPolicy.useMutation({
    onSuccess: () => setPolicyTarget(null),
  });
  const deleteMutation = client.deleteSecret.useMutation({
    toast: { fail: "Failed to delete secret" },
    onSuccess: () => {
      setDeleteName(null);
      setConflict(null);
    },
    onError: (error) => {
      if (isDeleteConflict({ error })) {
        setConflict(extractErrorMessage(error));
        return;
      }
    },
  });

  const backend = readyData(backendQuery);
  // Read-through backends reject value writes. Default to writable
  // while the config loads so the local backend never flickers read-only.
  const writable = backend?.writable ?? true;
  const options = filterOptions({
    usage,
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
      loading={secretsQuery.state === "loading"}
    >
      <div className="space-y-4">
        {showStorage && (
          <StorageStatusStrip read={backendQuery} />
        )}

        {showList && (
          <SettingsSection
            id="list"
            title="All secrets"
            description="Every secret with where it is used, its owner team and its rotation state."
          >
            {!writable && (
              <Alert className="mb-4">
                <AlertTitle>Values are managed outside Checkstack</AlertTitle>
                <AlertDescription>
                  Manage secret values in the external store. Record a
                  rotation here with Mark rotated so the
                  rotation status stays accurate.
                </AlertDescription>
              </Alert>
            )}
            {secrets.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Input
                aria-label="Filter secrets by name"
                placeholder="Filter by name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-48"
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
            )}
            {usageQuery.state === "error" && (
              <p className="mb-3 text-sm text-muted-foreground">
                Usage could not be loaded, so Used by is incomplete.{" "}
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto px-0"
                  onClick={() => void usageQuery.refetch()}
                >
                  Retry
                </Button>
              </p>
            )}
            {secretsQuery.state === "error" ? (
              <QueryErrorState
                error={secretsQuery.error}
                onRetry={() => void secretsQuery.refetch()}
                resource="secrets"
              />
            ) : secretsQuery.state === "denied" ? (
              <p className="text-sm text-muted-foreground">
                You cannot see secrets.
              </p>
            ) : secretsQuery.state === "loading" ||
              secretsQuery.state === "idle" ? (
              <LoadingSpinner />
            ) : visible.length === 0 ? (
              secrets.length === 0 ? (
                <EmptyState
                  title={writable ? "No secrets yet" : "No secrets indexed yet"}
                  description={
                    writable
                      ? "Store passwords and API keys once, then pick them in health checks, automations and integrations. Values are never shown again."
                      : "Secrets kept in the external store show up here once something uses them."
                  }
                  actions={
                    addButton ? (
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
                    ) : undefined
                  }
                  ownsCreateAction
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  No secrets match this filter.
                </p>
              )
            ) : (
              <SecretsTable
                secrets={visible}
                grouped={grouped}
                inaccessibleSources={inaccessibleSources}
                usageLoading={usageQuery.state === "loading"}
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
            {secrets.length > 0 && (
              <p className="mt-3 text-sm text-muted-foreground">
                Values are never shown. Setting a new value updates every place
                that uses the secret.
              </p>
            )}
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
        error={setMutation.error ? extractErrorMessage(setMutation.error) : null}
        onClose={() => {
          setRotateName(null);
          setMutation.reset();
        }}
        onSubmit={(value) => {
          if (rotateName) setMutation.mutate({ name: rotateName, value });
        }}
      />
      <RotationPolicyDialog
        name={policyTarget?.name ?? null}
        current={policyTarget?.rotateEveryDays ?? null}
        saving={policyMutation.isPending}
        error={
          policyMutation.error ? extractErrorMessage(policyMutation.error) : null
        }
        onClose={() => {
          setPolicyTarget(null);
          policyMutation.reset();
        }}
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
 * and the storage status with a link to the backend setup page. Values are write-only and never displayed.
 */
export const SecretsSettingsPage = wrapInSuspense(SettingsContent);
