import React from "react";
import { Link } from "react-router";
import { countLabel, resolveRoute } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { problemsRoutes } from "@checkstack/problems-common";
import { VoiceApi } from "@checkstack/voice-common";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  DateTimeText,
  standaloneLinkClass,
  QueryErrorState,
} from "@checkstack/ui";

/**
 * Why phone calls are not working, on the provider settings page: the same
 * state as the "Phone calls are not working" problem. Nothing while they work.
 */
export function ProviderHealthNotice(): React.ReactElement | null {
  const client = usePluginClient(VoiceApi);
  const health = client.getProviderHealth.useGatedQuery(
    {},
    {
      keepOnError: true,
      // The check after a saved setting runs on a server: ask until it is over.
      refetchInterval: (data) => (data?.broken ? 10_000 : false),
    },
  );
  const test = client.testProviderConnection.useGatedMutation({
    toast: { fail: "Could not test the phone provider" },
  });

  if (health.state === "error") {
    return (
      <QueryErrorState
        error={health.error}
        resource="whether phone calls work"
        onRetry={() => void health.refetch()}
      />
    );
  }
  const broken = health.state === "ready" ? health.data.broken : undefined;
  if (!broken) return null;
  const { failedAlertCalls, problemId } = broken;

  return (
    <Alert tone="danger">
      <AlertTitle>Phone calls are not working</AlertTitle>
      <AlertDescription>
        <div className="space-y-2 break-words">
          <p>
            {broken.providerName}: {broken.reason}
          </p>
          <p>
            Since <DateTimeText value={broken.since} mode="datetime" />. On-call
            alerts can&apos;t reach people by phone; other channels still work.
            {failedAlertCalls > 0 &&
              ` ${countLabel({ count: failedAlertCalls, singular: "alert call" })} failed.`}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              size="sm"
              disabled={!test.allowed || test.isPending}
              onClick={() => test.mutate({ providerId: broken.providerId })}
            >
              {test.isPending ? "Testing..." : "Test"}
            </Button>
            {problemId !== undefined && (
              <Link
                to={resolveRoute(problemsRoutes.routes.detail, { problemId })}
                className={standaloneLinkClass}
              >
                View problem
              </Link>
            )}
          </div>
          {test.data && (
            <p role="status">
              {test.data.message === broken.reason
                ? "Checked again: it still does not work."
                : test.data.message}
            </p>
          )}
        </div>
      </AlertDescription>
    </Alert>
  );
}
