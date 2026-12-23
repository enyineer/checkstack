import React, { useState } from "react";
import { ExternalLink } from "lucide-react";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  LoadingSpinner,
  SettingsPageLayout,
  SettingsSection,
  useToast,
  withToast,
  formatDateTime,
  QueryBoundary,
  linkClass,
  cn,
} from "@checkstack/ui";
import {
  usePluginClient,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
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
  const status = client.getStatus.useGatedQuery();
  const showLevel = useSettingsSectionShown("level");
  const showNext = useSettingsSectionShown("next-report");
  const showLast = useSettingsSectionShown("last-report");

  return (
    <SettingsPageLayout
      title="Usage reporting"
      description="Choose what anonymous usage data this instance shares, and see exactly what is sent."
    >
      <QueryBoundary
        query={status}
        resource="usage reporting"
        loading={
          <div className="flex justify-center py-8">
            <LoadingSpinner />
          </div>
        }
      >
        {(data) => (
        <div className="space-y-6">
          {showLevel && <LevelSection status={data} />}
          {showNext && <NextReportSection status={data} />}
          {showLast && <LastReportSection />}
          <p className="text-sm text-muted-foreground">
            The combined, anonymous numbers from every opted-in installation are
            public:{" "}
            <a
              href={PUBLIC_STATS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(linkClass, "inline-flex items-center gap-1")}
            >
              usage.checkstack.dev
              <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </p>
        </div>
        )}
      </QueryBoundary>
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
    const saved = await withToast(
      toast,
      setLevel.mutateAsync({ level: selected }),
      { ok: "Usage reporting updated", fail: "Could not update usage reporting" },
    );
    if (saved.ok) setPicked(undefined);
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
              ? "set by your server administrator"
              : status.needsDecision
                ? "not decided yet"
                : "set by an administrator"}
          </span>
        </div>

        {fixedByEnvironment ? (
          <Alert variant="info">
            <AlertDescription>
              Your server administrator set this level, so it cannot be changed
              here.
              <span className="mt-1 block text-xs text-muted-foreground">
                It comes from the CHECKSTACK_USAGE_REPORTING or DO_NOT_TRACK
                setting of the server. Remove that setting to choose here.
              </span>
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
          Reporting is off, so nothing is collected or sent.
          {status.source === "environment"
            ? ""
            : " Pick a level above to preview what it would send."}
        </p>
      ) : (
        <ReportPreview level={undefined} />
      )}
    </SettingsSection>
  );
}

function LastReportSection(): React.ReactElement {
  const client = usePluginClient(UsageReportingApi);
  const last = client.getLastReport.useGatedQuery();

  return (
    <SettingsSection
      id="last-report"
      title="Last report"
      description="The report that was last sent, as it was sent."
    >
      <QueryBoundary
        query={last}
        resource="the last report"
        loading={<LoadingSpinner />}
      >
        {(data) =>
          data.sentAt === null ? (
          <p className="text-sm text-muted-foreground">
            No report has been sent yet.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-foreground">
                {formatDateTime(data.sentAt)}
              </span>
              <Badge variant="outline">
                {formatReportStatus({ status: data.status })}
              </Badge>
            </div>
            {data.report && <ReportViewer report={data.report} />}
          </div>
          )
        }
      </QueryBoundary>
    </SettingsSection>
  );
}
