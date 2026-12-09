import React from "react";
import { useNavigate, useParams } from "react-router";
import { CalendarClock, CheckCheck, RefreshCw, Trash2 } from "lucide-react";
import {
  accessApiRef,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import {
  SecretsApi,
  secretsAccess,
  secretsResourceTypes,
  secretsRoutes,
  type SecretListItem,
} from "@checkstack/secrets-common";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  QueryErrorState,
  PageLayout,
  Skeleton,
  StatusPill,
  formatDate,
  formatRelativeTime,
  toastError,
  useToast,
} from "@checkstack/ui";
import {
  ResourceOwnerBadge,
  useResourcesManagedBy,
} from "@checkstack/auth-frontend";
import {
  DeleteSecretDialog,
  RotateSecretDialog,
  RotationPolicyDialog,
} from "../components/SecretDialogs";
import {
  groupReferencesByKind,
  groupUsageBySecret,
  hiddenUsageLabel,
  isDeleteConflict,
  isUnused,
  rotationDisplay,
  rotationPolicyLine,
  usageFor,
} from "../components/secrets.logic";

const BACKEND_LABELS: Record<string, string> = {
  local: "Local encrypted store",
  vault: "HashiCorp Vault",
};

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

function DateFact({ date }: { date: Date | null }): React.ReactElement {
  if (!date) return <span className="text-muted-foreground">never</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <span className="font-mono tabular-nums">{formatDate(date)}</span>
      <span className="text-muted-foreground">{formatRelativeTime(date)}</span>
    </span>
  );
}

const DetailContent: React.FC = () => {
  const { name = "" } = useParams<{ name: string }>();
  const client = usePluginClient(SecretsApi);
  const accessApi = useApi(accessApiRef);
  const toast = useToast();
  const navigate = useNavigate();

  const secretsQuery = client.listSecrets.useQuery();
  // One call for this secret's usage (the same read the list batches).
  const usageQuery = client.getSecretUsage.useQuery({ secretNames: [name] });
  const backendQuery = client.getBackendConfig.useQuery();

  const secret: SecretListItem | undefined = React.useMemo(
    () => secretsQuery.data?.find((s) => s.name === name),
    [secretsQuery.data, name],
  );
  const names = React.useMemo(() => [name], [name]);
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: secretsAccess.secret.manage,
    objectType: secretsResourceTypes.secret,
    resourceIds: names,
  });
  const owners = useResourcesManagedBy({
    resourceType: secretsResourceTypes.secret,
    resourceIds: names,
  });

  useBreadcrumbLabel({
    routeId: secretsRoutes.routes.detail.id,
    label: secret?.name,
  });

  const [rotateOpen, setRotateOpen] = React.useState(false);
  const [policyOpen, setPolicyOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [conflict, setConflict] = React.useState<string | null>(null);

  const setMutation = client.setSecret.useMutation({
    onSuccess: () => {
      setRotateOpen(false);
      toast.success(`Rotated ${name}`);
    },
    onError: (error) => toastError(toast, "Failed to rotate secret", error),
  });
  const markRotated = client.markSecretRotated.useMutation({
    onSuccess: () => toast.success("Marked as rotated"),
    onError: (error) => toastError(toast, "Failed to mark rotated", error),
  });
  const policyMutation = client.updateSecretPolicy.useMutation({
    onSuccess: () => setPolicyOpen(false),
    onError: (error) => toastError(toast, "Failed to save policy", error),
  });
  const deleteMutation = client.deleteSecret.useMutation({
    onSuccess: () => {
      setDeleteOpen(false);
      toast.success(`Deleted ${name}`);
      navigate(resolveRoute(secretsRoutes.routes.home));
    },
    onError: (error) => {
      if (isDeleteConflict({ error })) {
        setConflict(extractErrorMessage(error));
        return;
      }
      toastError(toast, "Failed to delete secret", error);
    },
  });

  const grouped = React.useMemo(
    () => groupUsageBySecret({ usage: usageQuery.data }),
    [usageQuery.data],
  );
  const entry = usageFor({ grouped, name });
  const inaccessibleSources = usageQuery.data?.inaccessibleSources ?? [];
  const groups = groupReferencesByKind({ references: entry.references });
  const hidden = hiddenUsageLabel({ hidden: entry.hidden });
  const writable = backendQuery.data?.writable ?? true;
  const manageable = canAccess(name);
  const loading = secretsQuery.isLoading;

  if (secretsQuery.isError) {
    return (
      <PageLayout title={name}>
        <QueryErrorState
          error={secretsQuery.error}
          onRetry={() => void secretsQuery.refetch()}
          resource="secret"
        />
      </PageLayout>
    );
  }

  if (!loading && !secret) {
    return (
      <PageLayout title={name}>
        <EmptyState
          title="Secret not found"
          description={`There is no secret named ${name}, or you cannot see it.`}
        />
      </PageLayout>
    );
  }

  const rotation = secret
    ? rotationDisplay({
        status: secret.rotationStatus,
        nextRotationAt: secret.nextRotationAt,
        now: new Date(),
      })
    : undefined;

  const actions =
    secret && manageable ? (
      <div className="flex flex-wrap items-center gap-2">
        {writable ? (
          <Button type="button" onClick={() => setRotateOpen(true)}>
            <RefreshCw className="h-4 w-4" />
            Set value
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={markRotated.isPending}
            onClick={() => markRotated.mutate({ name })}
          >
            <CheckCheck className="h-4 w-4" />
            Mark rotated
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={() => setPolicyOpen(true)}
        >
          <CalendarClock className="h-4 w-4" />
          Rotation policy
        </Button>
        {writable && (
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              setConflict(null);
              setDeleteOpen(true);
            }}
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </Button>
        )}
      </div>
    ) : undefined;

  return (
    <PageLayout
      title={name}
      subtitle={secret?.description ?? undefined}
      loading={loading}
      actions={actions}
    >
      {secret && rotation && (
        <div className="space-y-4">
          <Card className="bg-card">
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Fact label="Storage backend">
                  {BACKEND_LABELS[secret.backend] ?? secret.backend}
                </Fact>
                <Fact label="Value">
                  {secret.hasValue ? "Stored (never shown)" : "No value stored"}
                </Fact>
                {owners.canReadTeams && (
                  <Fact label="Owner team">
                    <ResourceOwnerBadge ownership={owners.getOwnership(name)} />
                  </Fact>
                )}
                <Fact label="Created">
                  <DateFact date={secret.createdAt} />
                </Fact>
                <Fact label="Updated">
                  <DateFact date={secret.updatedAt} />
                </Fact>
                <Fact label="Last rotated">
                  <DateFact date={secret.rotatedAt} />
                </Fact>
                <Fact label="Rotation policy">
                  <span className="flex flex-wrap items-center gap-2">
                    <span>
                      {rotationPolicyLine({
                        rotateEveryDays: secret.rotateEveryDays,
                      })}
                    </span>
                    <StatusPill tone={rotation.tone}>
                      {rotation.label}
                    </StatusPill>
                  </span>
                </Fact>
                {secret.nextRotationAt && (
                  <Fact label="Next rotation due">
                    <DateFact date={secret.nextRotationAt} />
                  </Fact>
                )}
              </dl>
            </CardContent>
          </Card>

          <Card className="bg-card">
            <CardHeader>
              <CardTitle>Used by</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {usageQuery.isLoading ? (
                <Skeleton variant="card" />
              ) : (
                <>
                  {groups.map((group) => (
                    <section
                      key={group.kindLabel}
                      aria-label={group.kindLabel}
                      className="space-y-1"
                    >
                      <h3 className="text-xs font-semibold text-muted-foreground">
                        {group.kindLabel}{" "}
                        <span className="font-mono tabular-nums">
                          {group.references.length}
                        </span>
                      </h3>
                      <ul className="divide-y divide-border rounded-md border border-border bg-card">
                        {group.references.map((reference) => (
                          <li
                            key={`${reference.objectType}:${reference.objectId}:${reference.fieldPath ?? ""}`}
                            className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
                          >
                            {reference.href ? (
                              <a
                                className="truncate text-link hover:underline"
                                href={reference.href}
                              >
                                {reference.objectName}
                              </a>
                            ) : (
                              <span className="truncate">
                                {reference.objectName}
                              </span>
                            )}
                            {reference.fieldPath && (
                              <code className="shrink-0 font-mono text-xs text-muted-foreground">
                                {reference.fieldPath}
                              </code>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                  {hidden && (
                    <p className="text-sm text-muted-foreground">
                      Also {hidden}.
                    </p>
                  )}
                  {groups.length === 0 && !hidden && (
                    <p className="text-sm text-muted-foreground">
                      {isUnused({ entry, inaccessibleSources })
                        ? "Nothing references this secret."
                        : "Usage could not be fully read, so this secret may still be in use."}
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <RotateSecretDialog
        name={rotateOpen ? name : null}
        usedByCount={entry.references.length + entry.hidden}
        saving={setMutation.isPending}
        onClose={() => setRotateOpen(false)}
        onSubmit={(value) => setMutation.mutate({ name, value })}
      />
      <RotationPolicyDialog
        name={policyOpen ? name : null}
        current={secret?.rotateEveryDays ?? null}
        saving={policyMutation.isPending}
        onClose={() => setPolicyOpen(false)}
        onSubmit={(rotateEveryDays) =>
          policyMutation.mutate({ name, rotateEveryDays })
        }
      />
      <DeleteSecretDialog
        name={deleteOpen ? name : null}
        references={entry.references}
        hidden={entry.hidden}
        conflictMessage={conflict}
        deleting={deleteMutation.isPending}
        onClose={() => {
          setDeleteOpen(false);
          setConflict(null);
        }}
        onDelete={(force) => deleteMutation.mutate({ name, force })}
      />
    </PageLayout>
  );
};

/**
 * Settings > Organization > Secrets > one secret: its metadata, rotation
 * policy and due state, and every object that uses it. Values are write-only
 * and never displayed. Gated like the list.
 */
export const SecretDetailPage = wrapInSuspense(DetailContent);
