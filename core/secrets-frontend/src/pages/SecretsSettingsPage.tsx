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
  QueryBoundary,
  SettingsPageLayout,
} from "@checkstack/ui";
import { doneText, loadErrorText, userFacingErrorText } from "@checkstack/common";
import {
  teamCreateErrorMessage,
  useResourcesManagedBy,
} from "@checkstack/auth-frontend";
import { StorageStatusStrip } from "../components/StorageStatusStrip";
import { SecretsTable } from "../components/SecretsTable";
import {
  AddSecretDialog,
  ReplaceValueDialog,
  ReplacementScheduleDialog,
} from "../components/SecretDialogs";
import { useDeleteSecret } from "../components/useDeleteSecret";
import {
  filterFromSearch,
  filterOptions,
  filterSecrets,
  groupUsageBySecret,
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
  const [addOpen, setAddOpen] = React.useState(false);
  const [addError, setAddError] = React.useState<string | null>(null);
  const [ownerError, setOwnerError] = React.useState<string | null>(null);
  const [rotateName, setRotateName] = React.useState<string | null>(null);
  const [policyTarget, setPolicyTarget] = React.useState<SecretListItem | null>(
    null,
  );

  const createMutation = client.createSecret.useGatedMutation({
    toast: { ok: ({ name }) => doneText({ thing: name, done: "created" }) },
    onSuccess: () => {
      setAddOpen(false);
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) {
        setOwnerError(inline);
        return;
      }
      setAddError(userFacingErrorText({ error, fallback: "Could not create the secret." }));
    },
  });
  // Failures of the two dialogs show inline in their dialog, not as a toast.
  const setMutation = client.setSecret.useMutation({
    toast: { ok: ({ name }) => doneText({ thing: name, done: "replaced" }) },
    onSuccess: () => {
      setRotateName(null);
    },
  });
  const markRotated = client.markSecretRotated.useMutation({
    toast: { ok: "Marked as replaced.", fail: "Could not mark it as replaced" },
  });
  const policyMutation = client.updateSecretPolicy.useMutation({
    onSuccess: () => setPolicyTarget(null),
  });
  const deleteSecret = useDeleteSecret();
  const replaceError = setMutation.error
    ? userFacingErrorText({ error: setMutation.error, fallback: "Could not replace the value." })
    : null;
  const scheduleError = policyMutation.error
    ? userFacingErrorText({ error: policyMutation.error, fallback: "Could not save the schedule." })
    : null;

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
  });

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
        New secret
      </Button>
    ) : undefined;

  return (
    <SettingsPageLayout
      width="table"
      title="Secrets"
      createAction={addButton}
      loading={secretsQuery.state === "loading"}
    >
      <div className="space-y-4">
        {showStorage && (
          <StorageStatusStrip read={backendQuery} />
        )}

        {showList && (
          <div id="section-list" className="scroll-mt-4 space-y-4">
            {!writable && (
              <Alert>
                <AlertTitle>Values are managed outside Checkstack</AlertTitle>
                <AlertDescription>
                  Change a value in the external store, then choose Mark as
                  replaced here, so Checkstack knows how old it is.
                </AlertDescription>
              </Alert>
            )}
            {usageQuery.state === "error" && (
              <p className="text-sm text-muted-foreground">
                {loadErrorText({ thing: "the usage" })} Used by is incomplete.{" "}
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto px-0"
                  onClick={() => void usageQuery.refetch()}
                >
                  Try again
                </Button>
              </p>
            )}
            {secrets.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Values are never shown. A new value reaches everything that uses
                the secret.
              </p>
            )}
            <QueryBoundary
              query={secretsQuery}
              resource="secrets"
              kind="table"
              denied={
                <p className="text-sm text-muted-foreground">
                  You cannot see secrets.
                </p>
              }
            >
              {() => (
              <SecretsTable
                secrets={visible}
                view={{
                  ariaLabel: "Which secrets to show",
                  options: options.map((option) => ({
                    value: option.id,
                    label: option.label,
                    count: option.count,
                  })),
                  value: filter,
                  onValueChange: setFilter,
                }}
                narrowed={filter !== "all"}
                emptyState={
                  <EmptyState
                    title={writable ? "No secrets yet" : "No secrets in use yet"}
                    description={
                      writable
                        ? "Store passwords and API keys once, then pick them in health checks, automations and integrations. Values are never shown again."
                        : "A secret from the external store shows up here once something uses it."
                    }
                    actions={addButton}
                    ownsCreateAction
                  />
                }
                grouped={grouped}
                inaccessibleSources={inaccessibleSources}
                usageLoading={usageQuery.state === "loading"}
                writable={writable}
                canManage={canAccess}
                ownership={owners.getOwnership}
                showOwner={owners.canReadTeams}
                actions={{
                  onReplace: setRotateName,
                  onMarkReplaced: (name) => markRotated.mutate({ name }),
                  onEditSchedule: setPolicyTarget,
                  onDelete: (name) =>
                    void deleteSecret({
                      name,
                      usage: usageFor({ grouped, name }),
                      inaccessibleSources: usage ? inaccessibleSources : [UNREAD_USAGE_SOURCE],
                    }),
                }}
              />
              )}
            </QueryBoundary>
          </div>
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
      <ReplaceValueDialog
        name={rotateName}
        usedByCount={
          usageFor({ grouped, name: rotateName ?? "" }).references.length +
          usageFor({ grouped, name: rotateName ?? "" }).hidden
        }
        saving={setMutation.isPending}
        error={replaceError}
        onClose={() => {
          setRotateName(null);
          setMutation.reset();
        }}
        onSubmit={(value) => {
          if (rotateName) setMutation.mutate({ name: rotateName, value });
        }}
      />
      <ReplacementScheduleDialog
        name={policyTarget?.name ?? null}
        current={policyTarget?.rotateEveryDays ?? null}
        saving={policyMutation.isPending}
        error={scheduleError}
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
    </SettingsPageLayout>
  );
};

/**
 * Settings > Organization > Secrets: the secret list (used by, owning team,
 * when to replace it, replace / schedule / delete with usage conflicts)
 * and where they are kept, with a link to change it. Values are write-only and never displayed.
 */
export const SecretsSettingsPage = wrapInSuspense(SettingsContent);
