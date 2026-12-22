import React from "react";
import { Link } from "react-router";
import { ExternalLink } from "lucide-react";
import { resolveRoute } from "@checkstack/common";
import { outboundProxyRoutes } from "@checkstack/outbound-proxy-common";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  LoadingSpinner,
  QueryBoundary,
  SettingsForm,
  SettingsPageLayout,
  SettingsSection,
  formatDateTime,
} from "@checkstack/ui";
import {
  readyData,
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import {
  UpdatesApi,
  updatesSettings,
  type UpdatesStatus,
} from "@checkstack/updates-common";
import { LastUpgradeSection } from "../components/LastUpgradeSection";
import { describeUpdateStatus, updateStatusText } from "../logic/status-text";

/**
 * Settings > Platform > Updates: the update check (status, Check now and the
 * check settings). The outbound proxy has its own page, linked below.
 */
export function UpdatesSettingsPage(): React.ReactElement {
  const client = usePluginClient(UpdatesApi);
  const status = client.getStatus.useGatedQuery();
  const showUpdateCheck = useSettingsSectionShown("update-check");
  const showLastUpgrade = useSettingsSectionShown("last-upgrade");

  return (
    <SettingsPageLayout
      title="Updates"
      description="Check for Checkstack updates."
    >
      <QueryBoundary
        query={status}
        resource="the update status"
        loading={
          <div className="flex justify-center py-8">
            <LoadingSpinner />
          </div>
        }
      >
        {(data) => (
          <div className="space-y-6">
            {showUpdateCheck && <UpdateCheckSection status={data} />}
            {showLastUpgrade && <LastUpgradeSection />}
            <p className="text-sm text-muted-foreground">
              Calls this instance makes to the public internet, including this
              update check and usage reports, go through the proxy and trusted certificates configured in{" "}
              <Link
                to={resolveRoute(outboundProxyRoutes.routes.settings)}
                className="text-link hover:underline"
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
      ok: "Update settings saved",
      fail: "Could not save the update settings",
    },
  });
  const checkNow = client.checkNow.useMutation({
    toast: { ok: "Update check finished", fail: "The update check failed" },
  });
  const value = readyData(settings);
  const view = describeUpdateStatus({
    lastCheck: status.lastCheck,
    enabled: status.enabled,
  });
  const forcedOff = status.source === "environment";

  return (
    <SettingsSection
      id="update-check"
      title="Update check"
      description="Whether this instance checks GitHub for a newer Checkstack release, and which releases count."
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
          {status.lastCheck !== null && (
            <span className="text-muted-foreground">
              Last checked {formatDateTime(status.lastCheck.checkedAt)}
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
              className="inline-flex items-center gap-1 text-link hover:underline"
            >
              Release notes
              <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          )}
        </div>

        {forcedOff && (
          <Alert variant="info">
            <AlertDescription>
              The update check is turned off by the server configuration
              (CHECKSTACK_UPDATE_CHECK=off) and cannot be changed here. Remove the
              variable to configure it in this page.
            </AlertDescription>
          </Alert>
        )}

        <SettingsForm
          settings={updatesSettings}
          value={value}
          onSave={(next) => save.mutateAsync(next)}
          saving={save.isPending}
          saveLabel="Save update settings"
        />
      </div>
    </SettingsSection>
  );
}
