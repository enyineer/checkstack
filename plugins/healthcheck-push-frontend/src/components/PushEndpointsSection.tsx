import React from "react";
import { Plus, RefreshCw, Trash2, Webhook } from "lucide-react";
import {
  Alert,
  AlertDescription,
  Button,
  CopyableValue,
  QueryErrorState,
  SectionHeader,
  StatusBadge,
  TabPanel,
  Tabs,
  useConfirm,
} from "@checkstack/ui";
import { trimTrailingSlashes } from "@checkstack/common";
import { usePluginClient, useRuntimeConfig } from "@checkstack/frontend-api";
import {
  HealthCheckApi,
  type AssignmentSettingsSectionContext,
} from "@checkstack/healthcheck-common";
import {
  PushApi,
  buildPushSnippets,
  buildPushUrl,
  type PushEndpoint,
  type PushSnippetId,
} from "@checkstack/healthcheck-push-common";
import {
  describeEndpointState,
  describeLastPing,
  describeNextDeadline,
  sliceLabel,
} from "../endpoint-view.logic";

/** A token that was just created or rotated: shown once, then gone. */
interface Revealed {
  environmentId: string | null;
  token: string;
}

/**
 * "Ping URL" in the health check editor's per-system sheet. Shown only for a
 * push check. The URL is created here (one per environment of the assignment),
 * revealed ONCE with copy buttons and setup snippets, and rotated or removed
 * here; afterwards the section shows when the last call arrived and when the
 * next is due.
 */
export function PushEndpointsSection(context: AssignmentSettingsSectionContext) {
  const healthClient = usePluginClient(HealthCheckApi);
  const configuration = healthClient.getConfiguration.useGatedQuery({
    id: context.configurationId,
  });
  const strategies = healthClient.getStrategies.useGatedQuery({});

  const strategyId =
    configuration.state === "ready" ? configuration.data?.strategyId : undefined;
  const isPush =
    strategies.state === "ready" &&
    strategies.data.find((strategy) => strategy.id === strategyId)?.capabilities
      ?.execution === "push";

  // Not a push check (or not known yet): this section has nothing to say.
  if (!isPush) return <></>;
  return <PushEndpoints {...context} />;
}

function PushEndpoints({
  configurationId,
  systemId,
  readOnly,
}: AssignmentSettingsSectionContext) {
  const client = usePluginClient(PushApi);
  const confirm = useConfirm();
  const { baseUrl } = useRuntimeConfig();
  const [revealed, setRevealed] = React.useState<Revealed | undefined>();

  const list = client.listEndpoints.useGatedQuery(
    { configId: configurationId, systemId },
    { gcTime: 0, refetchInterval: 30_000 },
  );

  const reveal = (environmentId: string | null) => (result: { token: string }) =>
    setRevealed({ environmentId, token: result.token });

  const create = client.createEndpoint.useGatedMutation({
    toast: { ok: "URL created", fail: "Failed to create the URL" },
    gateInput: { configId: configurationId },
  });
  const rotate = client.rotateEndpoint.useGatedMutation({
    toast: { ok: "URL rotated", fail: "Failed to rotate the URL" },
    gateInput: { configId: configurationId },
  });
  const revoke = client.revokeEndpoint.useGatedMutation({
    toast: { ok: "URL removed", fail: "Failed to remove the URL" },
    gateInput: { configId: configurationId },
  });

  const slice = (endpoint: PushEndpoint) => ({
    configId: configurationId,
    systemId,
    environmentId: endpoint.environmentId,
  });

  const onCreate = (endpoint: PushEndpoint) =>
    create.mutate(slice(endpoint), { onSuccess: reveal(endpoint.environmentId) });

  const onRotate = async (endpoint: PushEndpoint) => {
    const confirmed = await confirm({
      title: "Rotate this URL?",
      description:
        "The current URL stops working at once. Update the job with the new URL, or its calls are refused and the check turns unhealthy.",
      confirmLabel: "Rotate",
      variant: "danger",
    });
    if (confirmed) rotate.mutate(slice(endpoint), { onSuccess: reveal(endpoint.environmentId) });
  };

  const onRevoke = async (endpoint: PushEndpoint) => {
    const confirmed = await confirm({
      title: "Remove this URL?",
      description:
        "The URL stops working and Checkstack stops expecting calls for this part of the system.",
      confirmLabel: "Remove",
      variant: "danger",
    });
    if (!confirmed) return;
    if (revealed?.environmentId === endpoint.environmentId) setRevealed(undefined);
    revoke.mutate(slice(endpoint));
  };

  // A caller who may not read the endpoints gets no section.
  if (list.state === "denied") return <></>;

  return (
    <section aria-label="Ping URL" className="space-y-4 rounded-lg border bg-card p-4">
      <SectionHeader
        className="mb-0"
        icon={<Webhook className="h-5 w-5" />}
        title="Ping URL"
        description="Your job calls this URL when it runs. A missed call turns the check unhealthy."
      />
      {list.state === "error" ? (
        <QueryErrorState
          error={list.error}
          resource="the ping URL"
          onRetry={() => void list.refetch()}
        />
      ) : list.state === "ready" ? (
        <ul className="space-y-4">
          {list.data.endpoints.map((endpoint) => (
            <EndpointCard
              key={endpoint.environmentId ?? "system"}
              endpoint={endpoint}
              readOnly={readOnly}
              origin={baseUrl}
              expectStartPing={list.data.expectStartPing}
              revealedToken={
                revealed?.environmentId === endpoint.environmentId ? revealed.token : undefined
              }
              busy={create.isPending || rotate.isPending || revoke.isPending}
              onCreate={() => onCreate(endpoint)}
              onRotate={() => void onRotate(endpoint)}
              onRevoke={() => void onRevoke(endpoint)}
              onDismiss={() => setRevealed(undefined)}
            />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Loading the ping URL...</p>
      )}
    </section>
  );
}

function EndpointCard({
  endpoint,
  readOnly,
  origin,
  expectStartPing,
  revealedToken,
  busy,
  onCreate,
  onRotate,
  onRevoke,
  onDismiss,
}: {
  endpoint: PushEndpoint;
  readOnly: boolean;
  origin: string;
  expectStartPing: boolean;
  revealedToken: string | undefined;
  busy: boolean;
  onCreate: () => void;
  onRotate: () => void;
  onRevoke: () => void;
  onDismiss: () => void;
}) {
  const now = new Date();
  const state = describeEndpointState({ state: endpoint.state });
  const nextDeadline = describeNextDeadline({ endpoint, now });
  return (
    <li className="space-y-3 rounded-md border border-border bg-surface-inset p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-semibold">{sliceLabel({ endpoint })}</h3>
          <StatusBadge status={state.status} label={state.label} size="sm" />
        </div>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            {endpoint.hasToken ? (
              <>
                <Button size="sm" variant="secondary" disabled={busy} onClick={onRotate}>
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  Rotate URL
                </Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={onRevoke}>
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  Remove
                </Button>
              </>
            ) : (
              <Button size="sm" disabled={busy} onClick={onCreate}>
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Create URL
              </Button>
            )}
          </div>
        )}
      </div>

      {endpoint.hasToken && (
        <dl className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
          <div>{describeLastPing({ endpoint })}</div>
          {nextDeadline && <div>{nextDeadline}</div>}
        </dl>
      )}

      {revealedToken ? (
        <Revealed
          origin={origin}
          token={revealedToken}
          expectStartPing={expectStartPing}
          onDismiss={onDismiss}
        />
      ) : endpoint.hasToken ? (
        <p className="text-xs text-muted-foreground">
          The URL is shown once, when it is created. Lost it? Rotate the URL to get a new one.
        </p>
      ) : readOnly ? (
        <p className="text-xs text-muted-foreground">No URL has been created for this part yet.</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Create the URL, then add it to your job. Checkstack starts expecting calls as soon as it exists.
        </p>
      )}
    </li>
  );
}

function Revealed({
  origin,
  token,
  expectStartPing,
  onDismiss,
}: {
  origin: string;
  token: string;
  expectStartPing: boolean;
  onDismiss: () => void;
}) {
  const [tab, setTab] = React.useState<PushSnippetId>("curl");
  const snippets = buildPushSnippets({ origin, token, expectStartPing });
  return (
    <div className="space-y-3">
      <CopyableValue
        label="Ping URL"
        value={buildPushUrl({ origin, token })}
        shownOnce
        warningMessage="Copy this URL now. It contains the secret token and is not shown again. To get a new one, rotate the URL."
      />
      <Tabs
        items={snippets.map((snippet) => ({ id: snippet.id, label: snippet.label }))}
        activeTab={tab}
        onTabChange={(id) => setTab(id as PushSnippetId)}
      />
      {snippets.map((snippet) => (
        <TabPanel key={snippet.id} id={snippet.id} activeTab={tab} className="space-y-2">
          <p className="text-xs text-muted-foreground">{snippet.description}</p>
          <CopyableValue label={`${snippet.label} snippet`} value={snippet.code} multiline />
        </TabPanel>
      ))}
      <Alert variant="info">
        <AlertDescription>
          Prefer a header? Send <code>Authorization: Bearer &lt;token&gt;</code> to{" "}
          <code>{trimTrailingSlashes(origin)}/api/push</code> instead of putting the token in the path.
        </AlertDescription>
      </Alert>
      <Button size="sm" variant="secondary" onClick={onDismiss}>
        I have copied it
      </Button>
    </div>
  );
}
