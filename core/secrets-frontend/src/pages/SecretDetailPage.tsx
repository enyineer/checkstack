import React from "react";
import { useNavigate, useParams } from "react-router";
import { CalendarClock, CheckCheck, RefreshCw, Trash} from "lucide-react";
import {
  accessApiRef,
  useApi,
  readyData,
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
  secretNameSchema,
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
} from "@checkstack/ui";
import {
  ResourceOwnerBadge,
  useResourcesManagedBy,
} from "@checkstack/auth-frontend";
import { ReferenceLink } from "../components/ReferenceLink";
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
import { backendLabel } from "../components/secretsDisplay.logic";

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

const DetailContent: React.FC<{ name: string }> = ({ name }) => {
  const client = usePluginClient(SecretsApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();

  const secretsQuery = client.listSecrets.useGatedQuery();
  // One call for this secret's usage (the same read the list batches).
  const usageQuery = client.getSecretUsage.useGatedQuery({ secretNames: [name] });
  const backendQuery = client.getBackendConfig.useGatedQuery();

  const secrets = readyData(secretsQuery);
  const secret: SecretListItem | undefined = React.useMemo(
    () => secrets?.find((s) => s.name === name),
    [secrets, name],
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

  // Rotate and policy failures show inline in their dialog, not as a toast.
  const setMutation = client.setSecret.useMutation({
    toast: { ok: `Rotated ${name}` },
    onSuccess: () => {
      setRotateOpen(false);
    },
  });
  const markRotated = client.markSecretRotated.useMutation({
    toast: { ok: "Marked as rotated", fail: "Failed to mark rotated" },
  });
  const policyMutation = client.updateSecretPolicy.useMutation({
    onSuccess: () => setPolicyOpen(false),
  });
  const deleteMutation = client.deleteSecret.useMutation({
    toast: { ok: `Deleted ${name}`, fail: "Failed to delete secret" },
    onSuccess: () => {
      setDeleteOpen(false);
      navigate(resolveRoute(secretsRoutes.routes.home));
    },
    onError: (error) => {
      if (isDeleteConflict({ error })) {
        setConflict(extractErrorMessage(error));
        return;
      }
    },
  });

  // Usage feeds the delete / rotate dialogs' counts (a neutral fallback); the
  // "Used by" card below handles every state of the read itself.
  const usage = readyData(usageQuery);
  const grouped = React.useMemo(
    () => groupUsageBySecret({ usage }),
    [usage],
  );
  const entry = usageFor({ grouped, name });
  const inaccessibleSources = usage?.inaccessibleSources ?? [];
  const groups = groupReferencesByKind({ references: entry.references });
  const hidden = hiddenUsageLabel({ hidden: entry.hidden });
  // The backend config only labels the storage and picks the write actions
  // (a neutral fallback: the server refuses a write it cannot store).
  const backendConfig = readyData(backendQuery);
  const writable = backendConfig?.writable ?? true;
  const manageable = canAccess(name);
  const loading = secretsQuery.state === "loading";

  if (secretsQuery.state === "denied") {
    return (
      <PageLayout title={name}>
        <EmptyState
          title="You cannot see secrets"
          description="Ask an administrator for access to secrets."
        />
      </PageLayout>
    );
  }

  if (secretsQuery.state === "error") {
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

  if (secretsQuery.state === "ready" && !secret) {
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
            variant="secondary"
            disabled={markRotated.isPending}
            onClick={() => markRotated.mutate({ name })}
          >
            <CheckCheck className="h-4 w-4" />
            Mark rotated
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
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
            <Trash className="h-4 w-4" />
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
                  {backendQuery.state === "error" ? (
                    <span className="text-muted-foreground">
                      {secret.backend} (storage details could not be loaded)
                    </span>
                  ) : backendConfig === undefined ? (
                    // Still loading (or the caller cannot read the storage
                    // settings): never claim the backend is "unknown".
                    <span className="text-muted-foreground">
                      {backendQuery.state === "denied" ? "Not shown" : "Loading..."}
                    </span>
                  ) : (
                    backendLabel({ config: backendConfig, backendId: secret.backend })
                  )}
                </Fact>
                <Fact label="Value">
                  {secret.hasValue ? "Stored (never shown)" : "No value stored"}
                </Fact>
                {owners.canReadTeams && (
                  <Fact label="Owner team">
                    {owners.getOwnership(name) ? (
                      <ResourceOwnerBadge ownership={owners.getOwnership(name)} />
                    ) : (
                      <span className="text-muted-foreground">No owner team</span>
                    )}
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
                    {secret.rotateEveryDays !== null && (
                      <StatusPill status={rotation.status}>
                        {rotation.label}
                      </StatusPill>
                    )}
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
              {usageQuery.state === "error" ? (
                // Never "Nothing references this secret" for a failed read:
                // deleting a secret in use breaks what uses it.
                <QueryErrorState
                  error={usageQuery.error}
                  onRetry={() => void usageQuery.refetch()}
                  resource="secret usage"
                />
              ) : usageQuery.state === "denied" ? (
                <p className="text-sm text-muted-foreground">
                  You cannot see where this secret is used, so it may still be
                  in use.
                </p>
              ) : usageQuery.state === "ready" ? (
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
                            <ReferenceLink reference={reference} />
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
              ) : (
                <Skeleton variant="card" />
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <RotateSecretDialog
        name={rotateOpen ? name : null}
        usedByCount={entry.references.length + entry.hidden}
        saving={setMutation.isPending}
        error={setMutation.error ? extractErrorMessage(setMutation.error) : null}
        onClose={() => {
          setRotateOpen(false);
          setMutation.reset();
        }}
        onSubmit={(value) => setMutation.mutate({ name, value })}
      />
      <RotationPolicyDialog
        name={policyOpen ? name : null}
        current={secret?.rotateEveryDays ?? null}
        saving={policyMutation.isPending}
        error={
          policyMutation.error ? extractErrorMessage(policyMutation.error) : null
        }
        onClose={() => {
          setPolicyOpen(false);
          policyMutation.reset();
        }}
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
const DetailRoute: React.FC = () => {
  const { name = "" } = useParams<{ name: string }>();
  // A name that cannot be a secret (a typo, an internal marker, a stale link)
  // is "not found". It never reaches the API, which would answer 400.
  if (!secretNameSchema.safeParse(name).success) {
    return (
      <PageLayout title="Secret not found">
        <EmptyState
          title="Secret not found"
          description="There is no secret with that name, or you cannot see it."
        />
      </PageLayout>
    );
  }
  return <DetailContent name={name} />;
};

export const SecretDetailPage = wrapInSuspense(DetailRoute);
