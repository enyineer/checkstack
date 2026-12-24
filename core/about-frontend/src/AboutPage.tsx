import { useCallback, useEffect, useState } from "react";
import { Info, Scale } from "lucide-react";
import {
  SettingsPageLayout,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  FactList,
  LoadingSkeleton,
  NoValue,
  QueryErrorState,
  SettingsLink,
  StatTile,
  StatusGlyph,
  Subheading,
  linkClass,
  cn,
} from "@checkstack/ui";
import { countLabel } from "@checkstack/common";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { AboutSectionsSlot } from "@checkstack/about-common";
import {
  pluginManagerSettingsPage,
  versionText,
} from "@checkstack/pluginmanager-common";
import { AboutHero } from "./AboutHero";

/** The answer of `GET /api/about`. */
interface AboutInfo {
  /**
   * The Checkstack release: what the GitHub release and the Docker image are
   * tagged with, and what a release announcement names.
   */
  releaseVersion: string;
  /** Names and versions come from the same helper as on the Plugins page. */
  plugins: Array<{ title: string; version?: string; installed: boolean }>;
}

/** Where a release tag lives, so the shown number is verifiable in one click. */
const RELEASE_TAG_URL = "https://github.com/enyineer/checkstack/releases/tag/v";

/**
 * The shared base for the inner panels (version readouts, license panels): a
 * flat Porcelain surface with a 1px border.
 */
const PANEL_CLASS =
  "rounded-lg border border-border bg-card p-[var(--d-pad)]";

export function AboutPage() {
  const [aboutInfo, setAboutInfo] = useState<AboutInfo | undefined>();
  const [error, setError] = useState<unknown>();

  const load = useCallback(async () => {
    setError(undefined);
    try {
      const response = await fetch("/api/about");
      if (!response.ok) throw new Error(response.statusText);
      setAboutInfo((await response.json()) as AboutInfo);
    } catch (error_) {
      setError(error_);
    }
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <SettingsPageLayout title="About this installation">
      <div className="space-y-6">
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
                  <li className="py-1.5 first:pt-0">Use inside your company</li>
                  <li className="py-1.5">Personal projects</li>
                  <li className="py-1.5">Research and education</li>
                  <li className="py-1.5">Changing it and passing it on</li>
                  <li className="py-1.5 last:pb-0">
                    Building your own applications on top of it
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
                  <li className="py-1.5 first:pt-0">Selling it as a managed service</li>
                  <li className="py-1.5 last:pb-0">
                    Removing or bypassing its license checks
                  </li>
                </ul>
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-4">
              Do you want to offer Checkstack as a managed service? You need a
              commercial license.{" "}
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
            {error ? (
              <QueryErrorState
                error={error}
                resource="version"
                onRetry={() => void load()}
              />
            ) : aboutInfo ? (
              <div className="space-y-6">
                <StatTile
                  label="Checkstack release"
                  value={`v${aboutInfo.releaseVersion}`}
                  note={
                    <a
                      href={`${RELEASE_TAG_URL}${aboutInfo.releaseVersion}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(linkClass, "text-xs")}
                    >
                      Release notes and Docker tag
                    </a>
                  }
                />
                <AboutPlugins plugins={aboutInfo.plugins} />
              </div>
            ) : (
              <LoadingSkeleton kind="detail" />
            )}
          </CardContent>
        </Card>

        {/* Footer Attribution */}
        <p className="text-center text-xs text-muted-foreground py-4">
          Built for reliability engineers everywhere
        </p>
      </div>
    </SettingsPageLayout>
  );
}

/** The installed plugins by name; the built-in ones are part of the release, so only their number. */
function AboutPlugins({ plugins }: Pick<AboutInfo, "plugins">) {
  const installed = plugins
    .filter((plugin) => plugin.installed)
    .toSorted((a, b) => a.title.localeCompare(b.title));
  const builtIn = plugins.length - installed.length;
  return (
    <div className="space-y-3">
      <Subheading headingLevel={4}>Plugins</Subheading>
      <p className="text-sm text-muted-foreground">
        {countLabel({ count: builtIn, singular: "plugin is", plural: "plugins are" })} part
        of this release, and{" "}
        {installed.length === 0
          ? "no others are installed"
          : countLabel({
              count: installed.length,
              singular: "other is installed",
              plural: "others are installed",
            })}
        . The full list is under <SettingsLink page={pluginManagerSettingsPage} />.
      </p>
      {installed.length > 0 ? (
        <FactList
          facts={installed.map(({ title, version }) => ({
            label: title,
            value: versionText({ version }) ?? <NoValue />,
          }))}
        />
      ) : undefined}
    </div>
  );
}
