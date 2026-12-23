/**
 * Guards for how the app says that something is loading or could not be loaded.
 *
 * 1. The raw text of an error never reaches the screen ("Internal Server
 *    Error", "getaddrinfo ENOTFOUND host"). A page renders `QueryErrorState`;
 *    a toast or a line under a form uses `userFacingErrorText`. So no tsx file
 *    uses `extractErrorMessage` or prints `error.message`.
 * 2. A page loads with the skeleton of what it becomes (`QueryBoundary kind`,
 *    `LoadingSkeleton`). `LoadingSpinner` is for buttons and small panels.
 * 3. Every connection test answers through `runConnectionTest` or
 *    `toConnectionTestResult`, which put a system code into words.
 *
 * REMAINING lists the files that a later batch of the UI fix plan owns, per
 * batch. A list only gets shorter: a file that is clean must leave it, and no
 * file may be added.
 */
import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

type FilesByBatch = Record<string, readonly string[]>;

const REMAINING_RAW_TEXT: FilesByBatch = {
  "W1-C": [
    "core/ui/src/components/DynamicForm/DynamicOptionsField.tsx",
  ],
  "W1-F": [
    "core/navigation-frontend/src/components/StarToggle.tsx",
    "core/navigation-frontend/src/components/StarredRecentBand.tsx",
  ],
  "W2-A": [
    "core/triage-frontend/src/pages/WallLinksSettingsPage.tsx",
  ],
  "W2-B": [
    "core/incident-frontend/src/pages/IncidentEditorPage.tsx",
    "core/maintenance-frontend/src/components/MaintenanceUpdateForm.tsx",
    "core/maintenance-frontend/src/pages/MaintenanceEditorPage.tsx",
  ],
  "W2-C": [
    "core/catalog-frontend/src/components/ContactsEditor.tsx",
    "core/dependency-frontend/src/components/DependencyEditor.tsx",
    "core/dependency-frontend/src/components/DependencyMapPage.tsx",
  ],
  "W2-D": [
    "core/slo-frontend/src/pages/SloEditorPage.tsx",
  ],
  "W2-E": [
    "core/healthcheck-frontend/src/components/RunDetailPanel.tsx",
    "core/healthcheck-frontend/src/pages/HealthCheckEditorPage.tsx",
  ],
  "W2-G": [
    "core/logstream-frontend/src/components/CreateStreamDialog.tsx",
    "core/logstream-frontend/src/components/PatternBuilderDialog.tsx",
    "core/logstream-frontend/src/components/tabs/PatternsTab.tsx",
    "core/metricstream-frontend/src/components/CreateStreamDialog.tsx",
    "core/telemetry-frontend/src/components/TestConnectionButton.tsx",
    "core/tracestream-frontend/src/components/CreateStreamDialog.tsx",
  ],
  "W2-H": [
    "core/dashboards-frontend/src/components/CreateDashboardDialog.tsx",
  ],
  "W2-I": [
    "core/status-page-frontend/src/pages/StatusPageCreatePage.tsx",
  ],
  "W2-J": [
    "core/automation-frontend/src/editor/ScriptTestRenderer.tsx",
    "core/automation-frontend/src/editor/target/TargetPicker.tsx",
    "core/automation-frontend/src/pages/PlaygroundPanel.tsx",
  ],
  "W2-K": [
    "core/integration-frontend/src/pages/ConnectionEditorPage.tsx",
    "core/notification-frontend/src/components/team/TeamChannelSetupForm.tsx",
  ],
  "W2-L": [
    "core/gitops-frontend/src/pages/KindRegistryPage.tsx",
  ],
  "W2-M": [
    "core/oncall-frontend/src/components/AttachmentsSection.tsx",
    "core/oncall-frontend/src/components/ExternalPeopleSection.tsx",
    "core/oncall-frontend/src/components/ExternalSourceSection.tsx",
    "core/oncall-frontend/src/components/OverridesSection.tsx",
    "core/oncall-frontend/src/pages/PagingSyncPage.tsx",
    "core/oncall-frontend/src/pages/PolicyEditorPage.tsx",
    "core/oncall-frontend/src/pages/ScheduleEditorPage.tsx",
  ],
  "W2-N": [
    "core/voice-frontend/src/components/PronunciationsSection.tsx",
    "core/voice-frontend/src/components/SpeechLibrarySection.tsx",
    "core/voice-frontend/src/pages/CallBuilderPage.tsx",
  ],
  "W2-O": [
    "core/api-docs-frontend/src/EndpointDetailPanel.tsx",
    "core/auth-frontend/src/components/ApplicationsTab.tsx",
    "core/auth-frontend/src/components/CreateUserDialog.tsx",
    "core/auth-frontend/src/components/ExplainAccessLink.tsx",
    "core/auth-frontend/src/components/TeamAccessEditor.tsx",
    "core/auth-frontend/src/components/TeamResourceGrantsEditor.tsx",
    "core/auth-frontend/src/components/TeamsTab.tsx",
    "core/auth-frontend/src/components/access/AccessCheckerPanel.tsx",
  ],
  "W2-Q": [
    "core/satellite-frontend/src/components/CreateSatelliteDialog.tsx",
    "core/satellite-frontend/src/components/EditSatelliteDialog.tsx",
    "core/satellite-frontend/src/components/RotateSatelliteTokenDialog.tsx",
    "core/secrets-frontend/src/components/SecretCreate.tsx",
    "core/secrets-frontend/src/pages/SecretDetailPage.tsx",
    "core/secrets-frontend/src/pages/SecretsSettingsPage.tsx",
  ],
  "W2-R": [
    "core/script-packages-frontend/src/pages/SandboxSettingsPage.tsx",
    "core/script-packages-frontend/src/pages/ScriptPackagesSettingsPage.tsx",
    "core/storage-frontend/src/pages/StorageOverviewPage.tsx",
  ],
  "W2-S": [
    "core/about-frontend/src/AboutPage.tsx",
    "core/pluginmanager-frontend/src/components/SourceForm.tsx",
    "core/pluginmanager-frontend/src/pages/InstallPluginPage.tsx",
  ],
  "W2-T": [
    "core/ai-frontend/src/components/ConfirmCardView.tsx",
    "core/ai-frontend/src/pages/SkillsPage.tsx",
  ],
};

const REMAINING_PAGE_SPINNERS: FilesByBatch = {
  "W1-F": [
    "core/navigation-frontend/src/pages/FindabilitySettingsPage.tsx",
  ],
  "W2-B": [
    "core/announcement-frontend/src/pages/AnnouncementManagePage.tsx",
    "core/incident-frontend/src/pages/IncidentDetailPage.tsx",
    "core/incident-frontend/src/pages/IncidentsPage.tsx",
    "core/maintenance-frontend/src/pages/MaintenanceDetailPage.tsx",
    "core/maintenance-frontend/src/pages/MaintenancesPage.tsx",
  ],
  "W2-D": [
    "core/slo-frontend/src/pages/SloDetailPage.tsx",
  ],
  "W2-H": [
    "core/embed-frontend/src/pages/EmbedsSettingsPage.tsx",
  ],
  "W2-I": [
    "core/status-page-frontend/src/pages/StatusPageBuilderPage.tsx",
    "core/status-page-frontend/src/pages/StatusPagesListPage.tsx",
  ],
  "W2-J": [
    "core/automation-frontend/src/pages/AllRunsPanel.tsx",
    "core/automation-frontend/src/pages/ArtifactsPage.tsx",
    "core/automation-frontend/src/pages/AutomationEditPage.tsx",
    "core/automation-frontend/src/pages/AutomationsListPanel.tsx",
    "core/automation-frontend/src/pages/RunDetailPage.tsx",
    "core/automation-frontend/src/pages/RunsPage.tsx",
    "core/automation-frontend/src/pages/TemplatesPanel.tsx",
  ],
  "W2-K": [
    "core/integration-frontend/src/pages/ConnectionEditorPage.tsx",
    "core/integration-frontend/src/pages/IntegrationsLandingPage.tsx",
    "core/notification-frontend/src/pages/DeliveryChannelSetupPage.tsx",
    "core/notification-frontend/src/pages/NotificationRoutingPage.tsx",
    "core/notification-frontend/src/pages/NotificationSettingsPage.tsx",
    "core/notification-frontend/src/pages/team/TeamChannelSetupPage.tsx",
  ],
  "W2-L": [
    "core/gitops-frontend/src/pages/ProviderEditorPage.tsx",
    "plugins/backstage-frontend/src/pages/BackstageLinksPage.tsx",
    "plugins/backstage-frontend/src/pages/BackstageSetupPage.tsx",
  ],
  "W2-M": [
    "core/oncall-frontend/src/pages/PageDetailPage.tsx",
    "core/oncall-frontend/src/pages/PagesPage.tsx",
    "core/oncall-frontend/src/pages/PagingSyncPage.tsx",
    "core/oncall-frontend/src/pages/PoliciesPage.tsx",
    "core/oncall-frontend/src/pages/ScheduleEditorPage.tsx",
    "core/oncall-frontend/src/pages/SchedulesPage.tsx",
  ],
  "W2-Q": [
    "core/satellite-frontend/src/pages/SatelliteListPage.tsx",
    "core/secrets-frontend/src/pages/BackendSetupPage.tsx",
    "core/secrets-frontend/src/pages/SecretsSettingsPage.tsx",
  ],
  "W2-R": [
    "core/script-packages-frontend/src/pages/SandboxSettingsPage.tsx",
    "core/script-packages-frontend/src/pages/ScriptPackagesSettingsPage.tsx",
    "core/storage-frontend/src/pages/AdapterSetupPage.tsx",
    "core/storage-frontend/src/pages/StorageOverviewPage.tsx",
  ],
  "W2-S": [
    "core/outbound-proxy-frontend/src/pages/OutboundProxySettingsPage.tsx",
    "core/pluginmanager-frontend/src/pages/InstalledPluginsPage.tsx",
    "core/pluginmanager-frontend/src/pages/PluginEventsPage.tsx",
    "core/updates-frontend/src/pages/UpdatesSettingsPage.tsx",
    "core/usage-reporting-frontend/src/pages/UsageReportingPage.tsx",
  ],
  "W2-T": [
    "core/ai-frontend/src/pages/SkillsPage.tsx",
  ],
};

/**
 * The setup screen for a wrong `BASE_URL`: its message is written in
 * `runtime-config.tsx` for the person who installs Checkstack.
 */
const OWN_WORDS = ["core/frontend/src/App.tsx"];

function walk({ dir, found }: { dir: string; found: string[] }): string[] {
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "generated" && entry.name !== "node_modules") walk({ dir: full, found });
    } else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec|stories|d)\.tsx?$/.test(entry.name)) {
      found.push(full);
    }
  }
  return found;
}

const packages = ["core", "plugins"].flatMap((group) =>
  fs.readdirSync(path.join(ROOT, group)).map((name) => ({ group, name })),
);

function code(file: string): string {
  return fs
    .readFileSync(file, "utf8")
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/^\s*\/\/.*$/gm, "");
}

const screens = packages
  .filter(({ name }) => name.endsWith("-frontend") || ["ui", "frontend", "frontend-api"].includes(name))
  .flatMap(({ group, name }) => walk({ dir: path.join(ROOT, group, name, "src"), found: [] }))
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => ({ file: path.relative(ROOT, file), source: code(file) }));

/** `extractErrorMessage`, or an error's message inside braces (rendered or in a template). */
function printsRawText(source: string): boolean {
  if (source.includes("extractErrorMessage")) return true;
  return source
    .split("\n")
    .some((line) => /[eE]rror\.message\b/.test(line) && /\{[^{}]*[eE]rror\.message\b[^{}]*\}/.test(line));
}

function expectOnly({ hits, remaining }: { hits: string[]; remaining: FilesByBatch }): void {
  const listed = Object.values(remaining).flat();
  expect(hits.filter((file) => !listed.includes(file))).toEqual([]);
  // A clean file has to leave the list.
  expect(listed.filter((file) => !hits.includes(file))).toEqual([]);
}

describe("loading and failing look the same everywhere", () => {
  it("finds the patterns it looks for", () => {
    expect(printsRawText("<p>{extractErrorMessage(error)}</p>")).toBe(true);
    expect(printsRawText("<p>{read.error.message}</p>")).toBe(true);
    expect(printsRawText("<QueryErrorState error={read.error} />")).toBe(false);
    expect(screens.length).toBeGreaterThan(300);
  });

  it("no screen prints the raw text of an error", () => {
    expectOnly({
      hits: screens
        .filter(({ file, source }) => printsRawText(source) && !OWN_WORDS.includes(file))
        .map(({ file }) => file),
      remaining: REMAINING_RAW_TEXT,
    });
  });

  it("no page loads with a spinner", () => {
    expectOnly({
      hits: screens
        .filter(({ file, source }) => file.includes("/pages/") && /<LoadingSpinner\b/.test(source))
        .map(({ file }) => file),
      remaining: REMAINING_PAGE_SPINNERS,
    });
  });

  it("every connection test puts a failure into words", () => {
    // Their backends run in the platform's own managers.
    const inBackend: Record<string, string> = {
      queue: "core/backend/src/services/queue-manager.ts",
      cache: "core/backend/src/services/cache-manager.ts",
    };
    const missing = packages
      .filter(({ name }) => name.endsWith("-common"))
      .filter(({ group, name }) =>
        walk({ dir: path.join(ROOT, group, name, "src"), found: [] }).some((file) =>
          code(file).includes("connectionTestResultSchema"),
        ),
      )
      .map(({ group, name }) => ({ group, base: name.replace(/-common$/, "") }))
      .filter(({ group, base }) => {
        const files = inBackend[base]
          ? [path.join(ROOT, inBackend[base])]
          : [`${base}-backend`, `${base}-backend-api`].flatMap((name) =>
              walk({ dir: path.join(ROOT, group, name, "src"), found: [] }),
            );
        return !files.some((file) =>
          /\b(?:runConnectionTest|toConnectionTestResult|egressErrorText)\(/.test(code(file)),
        );
      })
      .map(({ base }) => base);
    expect(missing).toEqual([]);
  });
});
