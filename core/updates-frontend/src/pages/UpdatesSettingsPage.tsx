import React from "react";
import { Link } from "react-router";
import { ExternalLink } from "lucide-react";
import { resolveRoute, CHANGES_SAVED } from "@checkstack/common";
import { outboundProxyRoutes } from "@checkstack/outbound-proxy-common";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Disclosure,
  QueryBoundary,
  SettingsForm,
  SettingsPageLayout,
  SettingsSection,
  formatDateTime,
  linkClass, standaloneLinkClass,
  cn,
} from "@checkstack/ui";
import {
  readyData,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  UpdatesApi,
  updatesSettings,
  type UpdatesStatus,
} from "@checkstack/updates-common";
import { LastUpgradeSection } from "../components/LastUpgradeSection";
import { describeUpdateStatus, updateStatusText } from "../logic/status-text";

/**
 * The Updates tab of Settings > About this installation: the update check (status, Check now and the
 * check settings). The outbound proxy has its own page, linked below.
 */
export function UpdatesSettingsPage(): React.ReactElement {
  const client = usePluginClient(UpdatesApi);
  const status = client.getStatus.useGatedQuery();

  return (
    <SettingsPageLayout title="About this installation">
      <QueryBoundary
        query={status}
        resource="the update status"
        kind="form"
      >
        {(data) => (
          <div className="space-y-6">
            <UpdateCheckSection status={data} />
            <LastUpgradeSection />
            <p className="text-sm text-muted-foreground">
              The update check and usage reports reach the internet with the
              proxy and trusted certificates set in{" "}
              <Link
                to={resolveRoute(outboundProxyRoutes.routes.settings)}
                className={linkClass}
              >
                Outbound network
              </Link>
              .
            </p>
          </div>
        )}
      </QueryBoundary>
    </SettingsPageLayout>
  );
}

function UpdateCheckSection({
  status,
}: {
  status: UpdatesStatus;
}): React.ReactElement {
  const client = usePluginClient(UpdatesApi);
  const settings = client.getUpdatesSettings.useGatedQuery();
  const save = client.updateUpdatesSettings.useMutation({
    toast: {
      ok: CHANGES_SAVED,
      fail: "Could not save the update settings",
    },
  });
  const checkNow = client.checkNow.useMutation({
    toast: { ok: "Update check finished.", fail: "Could not check for updates" },
  });
  const value = readyData(settings);
  const view = describeUpdateStatus({
    lastCheck: status.lastCheck,
    lastError: status.lastError,
    enabled: status.enabled,
  });
  const forcedOff = status.source === "environment";
  const lastRun = status.lastError ?? status.lastCheck;

  return (
    <SettingsSection
      id="update-check"
      title="Update check"
      description="Whether Checkstack checks GitHub for a newer Checkstack release, and which releases count."
      actions={
        <Button
          variant="secondary"
          disabled={checkNow.isPending || forcedOff}
          onClick={() => void checkNow.mutateAsync({})}
        >
          Check now
        </Button>
      }
    >
      <div className="space-y-4" id="field-update-check">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Running</span>
          <Badge variant="outline">v{status.runningVersion}</Badge>
          {lastRun !== null && (
            <span className="text-muted-foreground">
              Last checked {formatDateTime(lastRun.checkedAt)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span
            className={
              view.kind === "never" || view.kind === "off"
                ? "text-muted-foreground"
                : "text-foreground"
            }
          >
            {updateStatusText(view)}
          </span>
          {view.kind === "available" && view.url !== null && (
            <a
              href={view.url}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(standaloneLinkClass, "inline-flex items-center gap-1")}
            >
              Release notes
              <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          )}
        </div>

        {status.enabled &&
          status.lastCheck !== null &&
          status.lastError !== null && (
            <Alert tone="warning">
              <AlertDescription>
                The last check failed. The result above is from{" "}
                {formatDateTime(status.lastCheck.checkedAt)}.
              </AlertDescription>
            </Alert>
          )}

        {forcedOff && (
          <Alert tone="info">
            <AlertDescription>
              Your server administrator turned the update check off. You cannot
              change this here.
              <Disclosure label="How to change this" className="mt-1">
                <p className="mt-1">
                  The server is started with the environment variable
                  CHECKSTACK_UPDATE_CHECK=off. Remove it and restart the server
                  to turn the check on here.
                </p>
              </Disclosure>
            </AlertDescription>
          </Alert>
        )}

        <SettingsForm
          settings={updatesSettings}
          value={value}
          onSave={(next) => save.mutateAsync(next)}
          pending={save.isPending}
        />
      </div>
    </SettingsSection>
  );
}
