import { useState, useEffect, useMemo } from "react";
import { Info, Scale } from "lucide-react";
import {
  SettingsPageLayout,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  DataTable,
  type DataTableColumn,
  LoadingSpinner,
  StatusGlyph,
  Subheading,
  Alert,
  AlertDescription,
  linkClass,
  cn,
} from "@checkstack/ui";
import { extractErrorMessage, loadErrorText } from "@checkstack/common";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { AboutSectionsSlot } from "@checkstack/about-common";
import { usePluginClient, readyData } from "@checkstack/frontend-api";
import {
  PluginManagerApi,
  groupPackagesByFeature,
  pluginIdFromPackageName,
  type PluginFeature,
} from "@checkstack/pluginmanager-common";
import { AboutHero } from "./AboutHero";

interface PluginInfo {
  name: string;
  version: string;
  type: "backend" | "frontend" | "common";
}

interface AboutInfo {
  /**
   * The platform release version: what the GitHub release is tagged with, what
   * the Docker image is tagged with, and what a release announcement names.
   * Optional so a frontend talking to an older backend degrades to showing the
   * core version alone rather than rendering "vundefined".
   */
  releaseVersion?: string;
  /**
   * `@checkstack/backend`'s own package version. Moves only when that package
   * changes, so it is usually BEHIND the release version - which is exactly
   * why both are shown, explicitly labelled.
   */
  coreVersion: string;
  plugins: PluginInfo[];
}

/** Where a release tag lives, so the shown number is verifiable in one click. */
const RELEASE_TAG_URL = "https://github.com/enyineer/checkstack/releases/tag/v";

/**
 * The shared base for the inner panels (version readouts, license panels): a
 * flat Porcelain surface with a 1px border.
 */
const PANEL_CLASS =
  "rounded-lg border border-border bg-card p-[var(--d-pad)]";

const pluginColumns: DataTableColumn<PluginFeature<PluginInfo>>[] = [
  {
    id: "name",
    header: "Plugin",
    sortValue: (feature) => feature.title,
    searchValue: (feature) => feature.title,
    cell: (feature) => (
      <span className="font-medium text-foreground">{feature.title}</span>
    ),
  },
  {
    id: "version",
    header: "Version",
    headClassName: "text-right",
    cellClassName: "text-right tabular-nums text-foreground",
    sortValue: (feature) => feature.version,
    cell: (feature) => feature.version,
  },
];

export function AboutPage() {
  const pluginClient = usePluginClient(PluginManagerApi);
  const [aboutInfo, setAboutInfo] = useState<AboutInfo | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    const fetchAboutInfo = async () => {
      try {
        const response = await fetch("/api/about");
        if (!response.ok) {
          throw new Error(`Failed to fetch about info: ${response.status}`);
        }
        const data = (await response.json()) as AboutInfo;
        setAboutInfo(data);
      } catch (error) {
        setError(extractErrorMessage(error, loadErrorText({ thing: "the version details" })));
      } finally {
        setLoading(false);
      }
    };

    void fetchAboutInfo();
  }, []);

  const pluginIds = useMemo(
    () => [
      ...new Set(
        (aboutInfo?.plugins ?? []).map((p) =>
          pluginIdFromPackageName({ name: p.name }),
        ),
      ),
    ],
    [aboutInfo],
  );
  const titlesRead = pluginClient.getPluginTitles.useGatedQuery(
    { pluginIds },
    { enabled: pluginIds.length > 0 },
  );
  const titles = readyData(titlesRead)?.titles;
  const features = useMemo(
    () =>
      groupPackagesByFeature({ packages: aboutInfo?.plugins ?? [], titles: titles ?? {} }),
    [aboutInfo, titles],
  );

  return (
    <SettingsPageLayout title="About this installation">
      {/* Hero Section */}
      <AboutHero />

      {/* Plugin-contributed sections. Each contribution is self-contained and
          gates itself, so the general About page stays ignorant of any specific
          plugin. */}
      <ExtensionSlot slot={AboutSectionsSlot} />

      {/* License Section */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <Scale className="h-5 w-5 text-muted-foreground" />
            <CardTitle className="text-lg">License</CardTitle>
          </div>
          <CardDescription>
            Checkstack is licensed under the{" "}
            <strong className="text-foreground">
              Elastic License 2.0 (ELv2)
            </strong>
            .
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Allowed panel: glyph shape + word, never hue alone. */}
            <div className={PANEL_CLASS}>
              <Subheading
                headingLevel={4}
                icon={<StatusGlyph status="up" />}
                className="text-status-up-text"
              >
                Allowed
              </Subheading>
              <ul className="mt-3 divide-y divide-border/60 text-sm text-muted-foreground">
                <li className="py-1.5 first:pt-0">Internal company use</li>
                <li className="py-1.5">Personal projects</li>
                <li className="py-1.5">Research and education</li>
                <li className="py-1.5">Modification and redistribution</li>
                <li className="py-1.5 last:pb-0">
                  Building applications on top
                </li>
              </ul>
            </div>
            {/* Not-allowed panel: glyph shape + word. */}
            <div className={PANEL_CLASS}>
              <Subheading
                headingLevel={4}
                icon={<StatusGlyph status="down" />}
                className="text-status-down-text"
              >
                Not allowed
              </Subheading>
              <ul className="mt-3 divide-y divide-border/60 text-sm text-muted-foreground">
                <li className="py-1.5 first:pt-0">Selling as a managed SaaS</li>
                <li className="py-1.5 last:pb-0">
                  Removing license protections
                </li>
              </ul>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-4">
            Need a commercial license to provide Checkstack as a managed / SaaS
            service?{" "}
            <a
              href="mailto:hi@enking.dev"
              className={linkClass}
            >
              Contact us
            </a>
          </p>
        </CardContent>
      </Card>

      {/* Version Information Section */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <Info className="h-5 w-5 text-muted-foreground" />
            <CardTitle className="text-lg">Version information</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          {loading && (
            <div className="flex justify-center py-6">
              <LoadingSpinner />
            </div>
          )}

          {error && (
            <Alert tone="danger">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {aboutInfo && (
            <div className="space-y-6">
              {/* Two versions, side by side and labelled. The RELEASE number
                  leads because it is the one users can match against a GitHub
                  release, a Docker tag, or a changelog; the core package
                  version is the supporting detail that used to be shown alone
                  and could not be reconciled with any of those. */}
              <div className="grid gap-3 sm:grid-cols-2">
                {aboutInfo.releaseVersion && (
                  <div className={PANEL_CLASS}>
                    <p className="text-3xl font-bold tabular-nums leading-none text-foreground">
                      v{aboutInfo.releaseVersion}
                    </p>
                    <div className="mt-2">
                      <p className="text-xs font-medium text-foreground">
                        Checkstack release
                      </p>
                      <a
                        href={`${RELEASE_TAG_URL}${aboutInfo.releaseVersion}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn(linkClass, "text-xs")}
                      >
                        Release notes and Docker tag
                      </a>
                    </div>
                  </div>
                )}

                {!aboutInfo.releaseVersion && (
                  <div className={PANEL_CLASS}>
                    <p className="text-3xl font-bold tabular-nums leading-none text-foreground">
                      v{aboutInfo.coreVersion}
                    </p>
                    <p className="mt-2 text-xs font-medium text-foreground">
                      Checkstack version
                    </p>
                  </div>
                )}
              </div>

              {/* Plugin versions, one row per feature (backend and frontend
                  packages of a plugin are one plugin). */}
              {features.length > 0 && (
                <div>
                  <Subheading headingLevel={4} className="mb-3">
                    Loaded plugins ({features.length})
                  </Subheading>
                  <DataTable
                    noun={{ singular: "plugin", plural: "plugins" }}
                    data={features}
                    columns={pluginColumns}
                    getRowId={(feature) => feature.pluginId}
                    searchPlaceholder="Search plugins..."
                    defaultSort={{ columnId: "name", direction: "asc" }}
                  />
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Footer Attribution */}
      <p className="text-center text-xs text-muted-foreground py-4">
        Built for reliability engineers everywhere
      </p>
    </SettingsPageLayout>
  );
}
