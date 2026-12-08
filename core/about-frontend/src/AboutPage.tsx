import { useState, useEffect } from "react";
import { Info, Scale } from "lucide-react";
import {
  PageLayout,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  DataTable,
  type DataTableColumn,
  LoadingSpinner,
  Badge,
  StatusGlyph,
  Alert,
  AlertDescription,
} from "@checkstack/ui";
import { extractErrorMessage } from "@checkstack/common";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { AboutSectionsSlot } from "@checkstack/about-common";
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
 * Formats a raw package name for display.
 * Strips `@checkstack/` prefix and converts to title case.
 * e.g., "@checkstack/healthcheck-http-backend" → "Healthcheck HTTP"
 */
function formatPluginName(name: string): string {
  const stripped = name.replace("@checkstack/", "");
  // Remove type suffixes (-backend, -frontend, -common)
  const withoutSuffix = stripped
    .replace(/-backend$/, "")
    .replace(/-frontend$/, "")
    .replace(/-common$/, "");
  // Title case with dashes as spaces
  return withoutSuffix
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * The shared base for the inner panels (version readouts, license panels): a
 * flat Porcelain surface with a 1px border.
 */
const PANEL_CLASS =
  "rounded-[var(--d-card-r)] border border-border bg-card p-[var(--d-pad)]";

const pluginColumns: DataTableColumn<PluginInfo>[] = [
  {
    id: "name",
    header: "Plugin",
    sortValue: (plugin) => plugin.name,
    searchValue: (plugin) => `${formatPluginName(plugin.name)} ${plugin.name}`,
    cell: (plugin) => (
      <>
        <span className="font-medium text-foreground">
          {formatPluginName(plugin.name)}
        </span>
        <span className="block font-mono text-xs text-muted-foreground">
          {plugin.name}
        </span>
      </>
    ),
  },
  {
    id: "type",
    header: "Type",
    // A plugin type is a category, not a status: a neutral outlined label.
    cell: (plugin) => <Badge variant="outline">{plugin.type}</Badge>,
  },
  {
    id: "version",
    header: "Version",
    headClassName: "text-right",
    cellClassName: "text-right font-mono tabular-nums text-foreground",
    sortValue: (plugin) => plugin.version,
    cell: (plugin) => plugin.version,
  },
];

export function AboutPage() {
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
        setError(extractErrorMessage(error, "Failed to load about info"));
      } finally {
        setLoading(false);
      }
    };

    void fetchAboutInfo();
  }, []);

  return (
    <PageLayout
      title="About Checkstack"
      icon={Info}
      subtitle="Platform information, license, and version details"
    >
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
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Allowed panel: glyph shape + word, never hue alone. */}
            <div className={PANEL_CLASS}>
              <h4 className="flex items-center gap-1.5 text-sm font-semibold text-status-up-text">
                <StatusGlyph status="up" />
                Allowed
              </h4>
              <ul className="mt-3 divide-y divide-border/60 text-sm text-muted-foreground">
                <li className="py-1.5 first:pt-0">Internal company use</li>
                <li className="py-1.5">Personal projects</li>
                <li className="py-1.5">Research &amp; education</li>
                <li className="py-1.5">Modification &amp; redistribution</li>
                <li className="py-1.5 last:pb-0">
                  Building applications on top
                </li>
              </ul>
            </div>
            {/* Not-allowed panel: glyph shape + word. */}
            <div className={PANEL_CLASS}>
              <h4 className="flex items-center gap-1.5 text-sm font-semibold text-status-down-text">
                <StatusGlyph status="down" />
                Not allowed
              </h4>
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
              className="text-link hover:underline"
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
            <CardTitle className="text-lg">Version Information</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          {loading && (
            <div className="flex justify-center py-6">
              <LoadingSpinner />
            </div>
          )}

          {error && (
            <Alert variant="error">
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
                        Checkstack Release
                      </p>
                      <a
                        href={`${RELEASE_TAG_URL}${aboutInfo.releaseVersion}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-link hover:underline"
                      >
                        Release notes and Docker tag
                      </a>
                    </div>
                  </div>
                )}

                <div className={PANEL_CLASS}>
                  <p className="text-3xl font-bold tabular-nums leading-none text-foreground">
                    v{aboutInfo.coreVersion}
                  </p>
                  <div className="mt-2">
                    <p className="text-xs font-medium text-foreground">
                      Checkstack Core
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Backend platform engine package
                    </p>
                  </div>
                </div>
              </div>

              {/* Plugin Versions Table */}
              {aboutInfo.plugins.length > 0 && (
                <div>
                  <div className="mb-3 flex items-baseline justify-between gap-3">
                    <h4 className="text-sm font-medium text-foreground">
                      Loaded Plugins ({aboutInfo.plugins.length})
                    </h4>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {aboutInfo.plugins.length} loaded
                    </span>
                  </div>
                  <DataTable
                    data={aboutInfo.plugins}
                    columns={pluginColumns}
                    getRowId={(plugin) => plugin.name}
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
        Built with ❤️ for reliability engineers everywhere
      </p>
    </PageLayout>
  );
}
