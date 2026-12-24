import React from "react";
import { useNavigate, useParams } from "react-router";
import { CalendarClock, CheckCheck, RefreshCw } from "lucide-react";
import {
  accessApiRef,
  useApi,
  readyData,
  useBreadcrumbLabel,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { resolveRoute, doneText, loadErrorText, userFacingErrorText, NO_TEAM_LABEL } from "@checkstack/common";
import {
  SecretsApi,
  secretsAccess,
  secretsResourceTypes,
  secretsRoutes,
  secretNameSchema,
  type SecretListItem,
} from "@checkstack/secrets-common";
import {
  NotFound,
  NoValue,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  QueryErrorState,
  PageLayout,
  Skeleton,
  DateTimeText,
  FactList,
  RowActionMenu,
  Subheading,
} from "@checkstack/ui";
import {
  ResourceOwnerBadge,
  useResourcesManagedBy,
} from "@checkstack/auth-frontend";
import { ReferenceLink } from "../components/ReferenceLink";
import {
  ReplaceValueDialog,
  ReplacementScheduleDialog,
} from "../components/SecretDialogs";
import { useDeleteSecret } from "../components/useDeleteSecret";
import {
  groupReferencesByKind,
  groupUsageBySecret,
  hiddenUsageLabel,
  isUnused,
  rotationDisplay,
  rotationPolicyLine,
  usageFor,
} from "../components/secrets.logic";
import { backendLabel } from "../components/secretsDisplay.logic";

function DateFact({ date }: { date: Date | null }): React.ReactElement {
  if (!date) return <NoValue word="Never" />;
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <DateTimeText value={date} mode="date" />
      <DateTimeText value={date} className="text-muted-foreground" />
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

  // Failures of the two dialogs show inline in their dialog, not as a toast.
  const setMutation = client.setSecret.useMutation({
    toast: { ok: doneText({ thing: name, done: "replaced" }) },
    onSuccess: () => {
      setRotateOpen(false);
    },
  });
  const markRotated = client.markSecretRotated.useMutation({
    toast: { ok: "Marked as replaced.", fail: "Could not mark it as replaced" },
  });
  const policyMutation = client.updateSecretPolicy.useMutation({
    onSuccess: () => setPolicyOpen(false),
  });
  const deleteSecret = useDeleteSecret();
  const replaceError = setMutation.error
    ? userFacingErrorText({ error: setMutation.error, fallback: "Could not replace the value." })
    : null;
  const scheduleError = policyMutation.error
    ? userFacingErrorText({ error: policyMutation.error, fallback: "Could not save the schedule." })
    : null;

  // Usage feeds the delete / replace dialogs' counts (a neutral fallback); the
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

  if (
    secretsQuery.state === "denied" ||
    (secretsQuery.state === "ready" && !secret)
  ) {
    return <SecretNotFound />;
  }

  if (secretsQuery.state === "error") {
    return (
      <PageLayout title="Secret">
        <QueryErrorState
          error={secretsQuery.error}
          onRetry={() => void secretsQuery.refetch()}
          resource="secret"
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

  const remove = async () => {
    const gone = await deleteSecret({
      name,
      usage: entry,
      inaccessibleSources: usage ? inaccessibleSources : ["usage"],
    });
    if (gone) void navigate(resolveRoute(secretsRoutes.routes.home));
  };

  const mainAction = writable ? (
    <Button type="button" onClick={() => setRotateOpen(true)}>
      <RefreshCw className="h-4 w-4" />
      Replace value
    </Button>
  ) : (
    <Button
      type="button"
      variant="secondary"
      disabled={markRotated.isPending}
      onClick={() => markRotated.mutate({ name })}
    >
      <CheckCheck className="h-4 w-4" />
      Mark as replaced
    </Button>
  );

  return (
    <PageLayout
      title={name}
      status={
        rotation && secret?.rotateEveryDays != null
          ? { kind: rotation.status, label: rotation.label }
          : undefined
      }
      subtitle={secret?.description ?? undefined}
      loading={loading}
      loadingKind="detail"
      actions={secret && manageable ? mainAction : undefined}
      moreActions={
        secret && manageable ? (
          <RowActionMenu
            items={[
              {
                label: "Replacement schedule",
                icon: CalendarClock,
                onClick: () => setPolicyOpen(true),
              },
              ...(writable ? [{ kind: "delete" as const, onClick: () => void remove() }] : []),
            ]}
          />
        ) : undefined
      }
    >
      {secret && rotation && (
        <div className="space-y-4">
          <Card className="bg-card">
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <FactList
                layout="stacked"
                columns={3}
                facts={[
                  {
                    label: "Kept in",
                    value:
                      backendQuery.state === "error" ? (
                        <span className="text-muted-foreground">
                          {loadErrorText({ thing: "where it is kept" })}
                        </span>
                      ) : backendConfig === undefined ? (
                        // Still loading (or the caller cannot read the storage
                        // settings): never claim the store is "unknown".
                        <span className="text-muted-foreground">
                          {backendQuery.state === "denied" ? "Not shown" : "Loading..."}
                        </span>
                      ) : (
                        backendLabel({ config: backendConfig, backendId: secret.backend })
                      ),
                  },
                  {
                    label: "Value",
                    value: secret.hasValue ? "Saved, never shown" : "No value yet",
                  },
                  owners.canReadTeams && {
                    label: "Owning team",
                    value: (
                      <ResourceOwnerBadge
                        ownership={owners.getOwnership(name)}
                        empty={<NoValue word={NO_TEAM_LABEL} />}
                      />
                    ),
                  },
                  { label: "Created", value: <DateFact date={secret.createdAt} /> },
                  { label: "Updated", value: <DateFact date={secret.updatedAt} /> },
                  { label: "Last replaced", value: <DateFact date={secret.rotatedAt} /> },
                  {
                    label: "Replacement schedule",
                    value: (
                      <span>
                        {rotationPolicyLine({
                          rotateEveryDays: secret.rotateEveryDays,
                        })}
                      </span>
                    ),
                  },
                  secret.nextRotationAt && {
                    label: "Next replacement due",
                    value: <DateFact date={secret.nextRotationAt} />,
                  },
                ]}
              />
            </CardContent>
          </Card>

          <Card className="bg-card">
            <CardHeader>
              <CardTitle>Used by</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {usageQuery.state === "error" ? (
                // Never "Nothing uses this secret" for a failed read:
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
                      <Subheading variant="label" count={group.references.length}>
                        {group.kindLabel}
                      </Subheading>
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
                        ? "Nothing uses this secret."
                        : "Checkstack could not find out everywhere this secret is used, so it may still be in use."}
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

      <ReplaceValueDialog
        name={rotateOpen ? name : null}
        usedByCount={entry.references.length + entry.hidden}
        saving={setMutation.isPending}
        error={replaceError}
        onClose={() => {
          setRotateOpen(false);
          setMutation.reset();
        }}
        onSubmit={(value) => setMutation.mutate({ name, value })}
      />
      <ReplacementScheduleDialog
        name={policyOpen ? name : null}
        current={secret?.rotateEveryDays ?? null}
        saving={policyMutation.isPending}
        error={scheduleError}
        onClose={() => {
          setPolicyOpen(false);
          policyMutation.reset();
        }}
        onSubmit={(rotateEveryDays) =>
          policyMutation.mutate({ name, rotateEveryDays })
        }
      />
    </PageLayout>
  );
};

/** Missing and hidden read the same: nobody learns that a secret exists. */
const SecretNotFound: React.FC = () => (
  <NotFound
    subject="secret"
    backTo={{ label: "secrets", to: resolveRoute(secretsRoutes.routes.home) }}
  />
);

/**
 * Settings > Organization > Secrets > one secret: its facts, when its
 * value is due to be replaced, and every object that uses it. Values are write-only
 * and never displayed. Gated like the list.
 */
const DetailRoute: React.FC = () => {
  const { name = "" } = useParams<{ name: string }>();
  // A name that cannot be a secret (a typo, an internal marker, a stale link)
  // is "not found". It never reaches the API, which would answer 400.
  if (!secretNameSchema.safeParse(name).success) {
    return <SecretNotFound />;
  }
  return <DetailContent name={name} />;
};

export const SecretDetailPage = wrapInSuspense(DetailRoute);
