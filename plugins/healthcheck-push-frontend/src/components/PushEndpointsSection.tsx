import React from "react";
import { Plus, RefreshCw } from "lucide-react";
import {
  Alert,
  ActionIcon,
  AlertDescription,
  Button,
  CopyableValue,
  QueryErrorState,
  SectionHeader,
  ShownOnceDialog,
  StatusBadge,
  TabPanel,
  Tabs,
  useConfirm,
  Panel,
  Spinner,
  Subheading,
} from "@checkstack/ui";
import { trimTrailingSlashes, doneText } from "@checkstack/common";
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

/**
 * "Ping URL" in the health check editor's per-system sheet. Shown only for a
 * push check. The URL is created here (one per environment of the assignment),
 * shown ONCE in the shared dialog with setup snippets, and rotated or removed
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
  // The token that was just created or replaced: shown once, then gone.
  const [token, setToken] = React.useState<string | undefined>();

  const list = client.listEndpoints.useGatedQuery(
    { configId: configurationId, systemId },
    { gcTime: 0, refetchInterval: 30_000 },
  );

  const reveal = (result: { token: string }) => setToken(result.token);

  const create = client.createEndpoint.useGatedMutation({
    toast: { fail: "Could not create the URL" },
    gateInput: { configId: configurationId },
  });
  const rotate = client.rotateEndpoint.useGatedMutation({
    toast: { fail: "Could not replace the URL" },
    gateInput: { configId: configurationId },
  });
  const revoke = client.revokeEndpoint.useGatedMutation({
    toast: { ok: doneText({ thing: "URL", done: "revoked" }), fail: "Could not revoke the URL" },
    gateInput: { configId: configurationId },
  });

  const slice = (endpoint: PushEndpoint) => ({
    configId: configurationId,
    systemId,
    environmentId: endpoint.environmentId,
  });

  const onCreate = (endpoint: PushEndpoint) =>
    create.mutate(slice(endpoint), { onSuccess: reveal });

  const onRotate = async (endpoint: PushEndpoint) => {
    const confirmed = await confirm.confirmAction({
      action: "replace",
      type: "URL",
      name: "this URL",
      effect:
        "The current URL stops working at once. Update the job with the new URL, or its calls are refused and the check goes down.",
    });
    if (confirmed) rotate.mutate(slice(endpoint), { onSuccess: reveal });
  };

  const onRevoke = async (endpoint: PushEndpoint) => {
    const confirmed = await confirm.confirmAction({
      action: "revoke",
      type: "URL",
      name: "this URL",
      effect:
        "It stops working, and Checkstack stops expecting calls for this part of the system.",
    });
    if (!confirmed) return;
    revoke.mutate(slice(endpoint));
  };

  // A caller who may not read the endpoints gets no section.
  if (list.state === "denied") return <></>;

  return (
    <Panel as="section" padding="lg" aria-label="Ping URL" className="space-y-4">
      <SectionHeader
        className="mb-0"
        title="Ping URL"
        description="Your job calls this URL when it runs. When a call does not arrive in time, the check goes down."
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
              busy={create.isPending || rotate.isPending || revoke.isPending}
              onCreate={() => onCreate(endpoint)}
              onRotate={() => void onRotate(endpoint)}
              onRevoke={() => void onRevoke(endpoint)}
            />
          ))}
        </ul>
      ) : (
        <Spinner label="Loading the ping URL..." />
      )}
      {token !== undefined && (
        <PingUrlDialog
          origin={baseUrl}
          token={token}
          expectStartPing={list.state === "ready" && list.data.expectStartPing}
          onClose={() => setToken(undefined)}
        />
      )}
    </Panel>
  );
}

function EndpointCard({
  endpoint,
  readOnly,
  busy,
  onCreate,
  onRotate,
  onRevoke,
}: {
  endpoint: PushEndpoint;
  readOnly: boolean;
  busy: boolean;
  onCreate: () => void;
  onRotate: () => void;
  onRevoke: () => void;
}) {
  const now = new Date();
  const state = describeEndpointState({ state: endpoint.state });
  const nextDeadline = describeNextDeadline({ endpoint, now });
  return (
    <Panel as="li" surface="inset" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <Subheading>{sliceLabel({ endpoint })}</Subheading>
          <StatusBadge status={state.status} label={state.label} size="sm" />
        </div>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            {endpoint.hasToken ? (
              <>
                <Button size="sm" variant="secondary" disabled={busy} onClick={onRotate}>
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  Replace URL
                </Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={onRevoke}>
                  <ActionIcon kind="revoke" className="mr-1.5 h-3.5 w-3.5" />
                  Revoke URL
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
        <div className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
          <div>{describeLastPing({ endpoint })}</div>
          {nextDeadline && <div>{nextDeadline}</div>}
        </div>
      )}

      {endpoint.hasToken ? (
        <p className="text-xs text-muted-foreground">
          The URL is shown once, when it is created. Lost it? Replace the URL to get a new one.
        </p>
      ) : readOnly ? (
        <p className="text-xs text-muted-foreground">No URL has been created for this part yet.</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Create the URL, then add it to your job. Checkstack starts expecting calls as soon as it exists.
        </p>
      )}
    </Panel>
  );
}

/** The new URL, shown once, with ready-made commands for the job that calls it. */
function PingUrlDialog({
  origin,
  token,
  expectStartPing,
  onClose,
}: {
  origin: string;
  token: string;
  expectStartPing: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = React.useState<PushSnippetId>("curl");
  const snippets = buildPushSnippets({ origin, token, expectStartPing });
  return (
    <ShownOnceDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      noun="ping URL"
      value={buildPushUrl({ origin, token })}
      hint="Add it to your job. Lost it? Replace the URL to get a new one."
    >
      {({ markCopied }) => (
        <>
          <Tabs
            items={snippets.map((snippet) => ({ id: snippet.id, label: snippet.label }))}
            value={tab}
            onValueChange={(id) => setTab(id as PushSnippetId)}
          />
          {snippets.map((snippet) => (
            <TabPanel key={snippet.id} id={snippet.id} activeTab={tab} className="space-y-2">
              <p className="text-xs text-muted-foreground">{snippet.description}</p>
              <CopyableValue
                noun={`${snippet.label} snippet`}
                value={snippet.code}
                multiline
                onCopied={markCopied}
              />
            </TabPanel>
          ))}
          <Alert tone="info">
            <AlertDescription>
              Prefer a header? Send <code>Authorization: Bearer &lt;token&gt;</code> to{" "}
              <code>{trimTrailingSlashes(origin)}/api/push</code> instead of putting the token in the path.
            </AlertDescription>
          </Alert>
        </>
      )}
    </ShownOnceDialog>
  );
}
