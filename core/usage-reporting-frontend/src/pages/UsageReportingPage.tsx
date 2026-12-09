import React, { useState } from "react";
import { ExternalLink } from "lucide-react";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  LoadingSpinner,
  QueryErrorState,
  SettingsPageLayout,
  SettingsSection,
  useToast,
  formatDateTime,
} from "@checkstack/ui";
import {
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import { extractErrorMessage } from "@checkstack/common";
import {
  UsageReportingApi,
  type UsageReportingLevel,
  type UsageReportingStatus,
} from "@checkstack/usage-reporting-common";
import { PayloadDisclosure } from "../components/PayloadDisclosure";
import { ReportPreview } from "../components/ReportPreview";
import { ReportViewer } from "../components/ReportViewer";
import { UsageLevelCards } from "../components/UsageLevelCards";
import { describeLevel, formatReportStatus } from "../logic/status-text";

/** The public page where the aggregated, anonymous numbers are published. */
export const PUBLIC_STATS_URL = "https://usage.checkstack.dev/";

/**
 * Settings > Platform > Usage reporting: the level (with who set it), what the
 * next report would contain, and the last report that was sent.
 */
export function UsageReportingPage(): React.ReactElement {
  const client = usePluginClient(UsageReportingApi);
  const status = client.getStatus.useQuery();
  const showLevel = useSettingsSectionShown("level");
  const showNext = useSettingsSectionShown("next-report");
  const showLast = useSettingsSectionShown("last-report");

  return (
    <SettingsPageLayout
      title="Usage reporting"
      description="Choose what anonymous usage data this instance shares, and see exactly what is sent."
    >
      {status.isLoading && (
        <div className="flex justify-center py-8">
          <LoadingSpinner />
        </div>
      )}
      {status.error && (
        <QueryErrorState
          error={status.error}
          onRetry={() => void status.refetch()}
          resource="usage reporting"
        />
      )}
      {status.data && (
        <div className="space-y-6">
          {showLevel && <LevelSection status={status.data} />}
          {showNext && <NextReportSection status={status.data} />}
          {showLast && <LastReportSection />}
          <p className="text-sm text-muted-foreground">
            The combined, anonymous numbers from every opted-in installation are
            public:{" "}
            <a
              href={PUBLIC_STATS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-link hover:underline"
            >
              usage.checkstack.dev
              <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </p>
        </div>
      )}
    </SettingsPageLayout>
  );
}

function LevelSection({
  status,
}: {
  status: UsageReportingStatus;
}): React.ReactElement {
  const client = usePluginClient(UsageReportingApi);
  const setLevel = client.setLevel.useMutation();
  const toast = useToast();
  const [picked, setPicked] = useState<UsageReportingLevel | undefined>();
  const fixedByEnvironment = status.source === "environment";
  const selected = picked ?? status.level;
  const changed = selected !== status.level;

  const save = async (): Promise<void> => {
    try {
      await setLevel.mutateAsync({ level: selected });
      setPicked(undefined);
      toast.success("Usage reporting updated");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update usage reporting"));
    }
  };

  return (
    <SettingsSection
      id="level"
      title="Level"
      description="Nothing is sent unless you choose a level. It is never sold or shared, and it is anonymous."
    >
      <div className="space-y-4" id="field-level">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Currently</span>
          <Badge variant="outline">{describeLevel({ level: status.level })}</Badge>
          <span className="text-muted-foreground">
            {fixedByEnvironment
              ? "set by the environment"
              : status.needsDecision
                ? "not decided yet"
                : "set by an administrator"}
          </span>
        </div>

        {fixedByEnvironment ? (
          <Alert variant="info">
            <AlertDescription>
              This level is set by the environment variable
              CHECKSTACK_USAGE_REPORTING (or DO_NOT_TRACK=1, which turns
              reporting off) and cannot be changed here. Remove the variable to
              choose in this page.
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <UsageLevelCards<UsageReportingLevel>
              includeOff
              value={selected}
              onChange={setPicked}
              disabled={setLevel.isPending}
            />
            <PayloadDisclosure
              level={selected === "off" ? undefined : selected}
            />
            <div className="flex justify-end">
              <Button
                variant="primary"
                disabled={!changed || setLevel.isPending}
                onClick={() => void save()}
              >
                Save level
              </Button>
            </div>
          </>
        )}
      </div>
    </SettingsSection>
  );
}

function NextReportSection({
  status,
}: {
  status: UsageReportingStatus;
}): React.ReactElement {
  return (
    <SettingsSection
      id="next-report"
      title="Next report"
      description="What would be sent now at the current level. One report is sent per day for the whole cluster."
    >
      {status.level === "off" ? (
        <p className="text-sm text-muted-foreground">
          Reporting is off, so nothing is collected or sent. Pick a level above
          to preview what it would send.
        </p>
      ) : (
        <ReportPreview level={undefined} />
      )}
    </SettingsSection>
  );
}

function LastReportSection(): React.ReactElement {
  const client = usePluginClient(UsageReportingApi);
  const last = client.getLastReport.useQuery();

  return (
    <SettingsSection
      id="last-report"
      title="Last report"
      description="The report that was last sent, as it was sent."
    >
      {last.isLoading && <LoadingSpinner />}
      {last.error && (
        <QueryErrorState
          error={last.error}
          onRetry={() => void last.refetch()}
          resource="the last report"
        />
      )}
      {last.data &&
        (last.data.sentAt === null ? (
          <p className="text-sm text-muted-foreground">
            No report has been sent yet.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-foreground">
                {formatDateTime(last.data.sentAt)}
              </span>
              <Badge variant="outline">
                {formatReportStatus({ status: last.data.status })}
              </Badge>
            </div>
            {last.data.report && <ReportViewer report={last.data.report} />}
          </div>
        ))}
    </SettingsSection>
  );
}
