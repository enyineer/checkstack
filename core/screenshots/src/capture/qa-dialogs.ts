import type { Page } from "@playwright/test";
import { AREAS, areaOf } from "./qa-areas.ts";
import type { QaEntry, Variant } from "./qa-shoot.ts";

/** The dialog / sheet / popover / confirmation / menu components of the frontends, by short key. */
export const COMPONENT_FILES = {
  DiffView: "core/ai-frontend/src/components/DiffView.tsx",
  MemoryList: "core/ai-frontend/src/components/MemoryList.tsx",
  SystemMemoryButton: "core/ai-frontend/src/components/SystemMemoryButton.tsx",
  EndpointDetailPanel: "core/api-docs-frontend/src/EndpointDetailPanel.tsx",
  ExplainAccessLink: "core/auth-frontend/src/components/ExplainAccessLink.tsx",
  LinkRequestsTab: "core/auth-frontend/src/components/LinkRequestsTab.tsx",
  ResourceManagedBy: "core/auth-frontend/src/components/ResourceManagedBy.tsx",
  RolesTab: "core/auth-frontend/src/components/RolesTab.tsx",
  TeamSystemsSection: "core/auth-frontend/src/components/TeamSystemsSection.tsx",
  UserPickerCombobox: "core/auth-frontend/src/components/UserPickerCombobox.tsx",
  UsersTab: "core/auth-frontend/src/components/UsersTab.tsx",
  MySessionsCard: "core/auth-frontend/src/components/sessions/MySessionsCard.tsx",
  OAuthClientsCard: "core/auth-frontend/src/components/sessions/OAuthClientsCard.tsx",
  UserSessionsDialog: "core/auth-frontend/src/components/sessions/UserSessionsDialog.tsx",
  AutomationGroupCombobox: "core/automation-frontend/src/components/AutomationGroupCombobox.tsx",
  RunNowDialog: "core/automation-frontend/src/components/RunNowDialog.tsx",
  SaveBlockersSummary: "core/automation-frontend/src/components/SaveBlockersSummary.tsx",
  ItemPicker: "core/automation-frontend/src/editor/ItemPicker.tsx",
  AllRunsPanel: "core/automation-frontend/src/pages/AllRunsPanel.tsx",
  AutomationsListPanel: "core/automation-frontend/src/pages/AutomationsListPanel.tsx",
  RunsPage: "core/automation-frontend/src/pages/RunsPage.tsx",
  EnvironmentFieldsDialog: "core/catalog-frontend/src/components/EnvironmentFieldsDialog.tsx",
  AssignMenu: "core/catalog-frontend/src/components/manage/AssignMenu.tsx",
  MembershipChips: "core/catalog-frontend/src/components/manage/MembershipChips.tsx",
  SystemActionsMenu: "core/catalog-frontend/src/components/system-hub/SystemActionsMenu.tsx",
  AddMenu: "core/dashboards-frontend/src/components/AddMenu.tsx",
  DashboardPanel: "core/dashboards-frontend/src/components/DashboardPanel.tsx",
  GlobalPinsDialog: "core/dashboards-frontend/src/components/GlobalPinsDialog.tsx",
  HomePinMenu: "core/dashboards-frontend/src/components/HomePinMenu.tsx",
  PinDashboardsDialog: "core/dashboards-frontend/src/components/PinDashboardsDialog.tsx",
  TimeControls: "core/dashboards-frontend/src/components/TimeControls.tsx",
  WidgetPickerDialog: "core/dashboards-frontend/src/components/WidgetPickerDialog.tsx",
  HomeRoute: "core/frontend/src/shell/HomeRoute.tsx",
  RightPanel: "core/frontend/src/shell/RightPanel.tsx",
  ShellBreadcrumbs: "core/frontend/src/shell/ShellBreadcrumbs.tsx",
  TimeRangeControl: "core/frontend/src/shell/TimeRangeControl.tsx",
  ProvenanceStatus: "core/gitops-frontend/src/components/ProvenanceStatus.tsx",
  SystemOverridesSheet: "core/healthcheck-frontend/src/components/assignments/SystemOverridesSheet.tsx",
  MutePatternDialog: "core/logstream-frontend/src/components/MutePatternDialog.tsx",
  PatternBuilderDialog: "core/logstream-frontend/src/components/PatternBuilderDialog.tsx",
  PatternsTab: "core/logstream-frontend/src/components/tabs/PatternsTab.tsx",
  logstreamSettingsTab: "core/logstream-frontend/src/components/tabs/SettingsTab.tsx",
  MetricCombobox: "core/metricstream-frontend/src/components/MetricCombobox.tsx",
  metricstreamSettingsTab: "core/metricstream-frontend/src/components/tabs/SettingsTab.tsx",
  ChannelIdentityAdminPanel: "core/notification-frontend/src/components/ChannelIdentityAdminPanel.tsx",
  ChatAccountsSection: "core/notification-frontend/src/components/ChatAccountsSection.tsx",
  NotificationSubjects: "core/notification-frontend/src/components/NotificationSubjects.tsx",
  TeamChannelsSection: "core/notification-frontend/src/components/team/TeamChannelsSection.tsx",
  OverridesSection: "core/oncall-frontend/src/components/OverridesSection.tsx",
  InstallPluginPage: "core/pluginmanager-frontend/src/pages/InstallPluginPage.tsx",
  PackageNameCombobox: "core/script-packages-frontend/src/components/PackageNameCombobox.tsx",
  PackageVersionCombobox: "core/script-packages-frontend/src/components/PackageVersionCombobox.tsx",
  SecretPicker: "core/secrets-frontend/src/components/SecretPicker.tsx",
  StorageOverviewPage: "core/storage-frontend/src/pages/StorageOverviewPage.tsx",
  CreateStreamDialog: "core/telemetry-frontend/src/components/CreateStreamDialog.tsx",
  RotateSecretDialog: "core/telemetry-frontend/src/components/RotateSecretDialog.tsx",
  SignalsFilterBar: "core/telemetry-frontend/src/pages/signals/SignalsFilterBar.tsx",
  Tip: "core/tips-frontend/src/components/Tip.tsx",
  TraceView: "core/tracestream-frontend/src/components/TraceView.tsx",
  tracestreamSettingsTab: "core/tracestream-frontend/src/components/tabs/SettingsTab.tsx",
  ConsentDialog: "core/usage-reporting-frontend/src/components/ConsentDialog.tsx",
  NodeSheet: "core/voice-frontend/src/flow-editor/NodeSheet.tsx",
  VoiceSettingsPage: "core/voice-frontend/src/pages/VoiceSettingsPage.tsx",
  BrowserStepsEditor: "plugins/healthcheck-browser-frontend/src/components/BrowserStepsEditor.tsx",
  ExportDialog: "plugins/healthcheck-browser-frontend/src/components/ExportDialog.tsx",
  ImportReviewSheet: "plugins/healthcheck-browser-frontend/src/components/ImportReviewSheet.tsx",
  SnapshotPicker: "plugins/healthcheck-browser-frontend/src/components/SnapshotPicker.tsx",
  AddStep: "plugins/healthcheck-http-frontend/src/AddStep.tsx",
  BodyEditor: "plugins/healthcheck-http-frontend/src/BodyEditor.tsx",
  PushEndpointsSection: "plugins/healthcheck-push-frontend/src/components/PushEndpointsSection.tsx",
} as const;

export type ComponentKey = keyof typeof COMPONENT_FILES;
type Step = (page: Page) => Promise<void>;

const ROLES = ["button", "menuitem", "radio", "tab", "combobox", "link", "option", "switch", "checkbox"] as const;

/** Click the first visible control (any interactive role) whose name matches. */
export const tap = (name: RegExp | string, { nth = 0 }: { nth?: number } = {}): Step => async (page) => {
  let found = page.getByRole(ROLES[0], { name });
  for (const role of ROLES.slice(1)) found = found.or(page.getByRole(role, { name }));
  await found.nth(nth).click({ timeout: 9000 });
  await page.waitForTimeout(800);
};

/** Click text that is not exposed as a control (a card, a node, a table row). */
export const tapText = (text: RegExp | string): Step => async (page) => {
  await page.getByText(text).first().click({ timeout: 9000 });
  await page.waitForTimeout(800);
};

const seq = (...steps: Step[]): Step => async (page) => {
  for (const step of steps) await step(page);
};

export interface DialogSpec {
  key: string;
  covers: readonly ComponentKey[];
  route: string;
  state: string;
  steps: readonly Step[];
  /** Shown big (dialog/sheet): also shot in dark. */
  big?: boolean;
  /** Extra setup before the page loads (request mocks). */
  mock?: (page: Page) => Promise<void>;
}

const D: readonly Variant[] = ["desktop", "phone", "dark"];
const M: readonly Variant[] = ["desktop", "phone"];

/** The page of every dialog-like component, with the steps that open it. */
export function dialogSpecs({ ids }: { ids: Record<string, string | undefined> }): DialogSpec[] {
  const sys = `/systems/${ids.system}`;
  const spec = (s: DialogSpec): DialogSpec => s;
  const out: DialogSpec[] = [
    spec({ key: "memory-delete", covers: ["MemoryList"], route: "/automations/assistant/memory", state: "Assistant memory: delete confirmation", steps: [tap(/^Delete memory/)], big: true }),
    spec({ key: "system-actions-menu", covers: ["SystemActionsMenu"], route: sys, state: "System hub: more-actions menu", steps: [tap(/^More actions for/)] }),
    spec({ key: "system-memory-sheet", covers: ["SystemMemoryButton"], route: sys, state: "System hub: assistant memory sheet", steps: [tap(/^More actions for/), tap(/memory/i)], big: true }),
    spec({ key: "explain-access-user", covers: ["ExplainAccessLink", "UsersTab"], route: "/settings/access/users", state: "Users: what can this user do (explain access)", steps: [tap(/^What can Amara Osei do/)], big: true }),
    spec({ key: "user-sessions", covers: ["UserSessionsDialog"], route: "/settings/access/users", state: "Users: sessions of a user", steps: [tap(/^Sessions of Amara Osei/)], big: true }),
    spec({ key: "user-delete", covers: ["UsersTab"], route: "/settings/access/users", state: "Users: delete confirmation", steps: [tap(/^Delete Amara Osei/)], big: true }),
    spec({ key: "user-edit-roles", covers: ["UsersTab"], route: "/settings/access/users", state: "Users: edit roles popover", steps: [tap(/^Edit roles of Amara Osei/)] }),
    spec({ key: "role-delete", covers: ["RolesTab"], route: "/settings/access/roles", state: "Roles: delete confirmation", steps: [tap(/^Delete GitOps deployer/)], big: true }),
    spec({ key: "managed-by", covers: ["ResourceManagedBy"], route: `/incidents/${ids.incidentActive}`, state: "Incident: who can act on this (popover)", steps: [tap(/^Show who can act on this/)] }),
    spec({ key: "my-session-revoke", covers: ["MySessionsCard"], route: "/settings/profile", state: "Profile: revoke a session (confirmation)", steps: [tap(/^Revoke Chrome/)], big: true }),
    spec({ key: "team-channel-remove", covers: ["TeamChannelsSection"], route: "/settings/profile", state: "Profile: remove a team channel (confirmation)", steps: [tap(/^Remove payments-oncall/)], big: true }),
    spec({ key: "team-systems-remove", covers: ["TeamSystemsSection", "UserPickerCombobox"], route: "/settings/access/teams", state: "Team detail: systems and member picker", steps: [tap(/^Open Payments/)] }),
    spec({ key: "automation-run-now", covers: ["RunNowDialog"], route: `/automations/${ids.automation}`, state: "Automation editor: run now dialog", steps: [tap(/^Run now/)], big: true }),
    spec({ key: "automation-blockers", covers: ["SaveBlockersSummary"], route: `/automations/${ids.automation}`, state: "Automation editor: what blocks saving (popover)", steps: [tap(/to finish before saving/)] }),
    spec({ key: "automation-group", covers: ["AutomationGroupCombobox"], route: `/automations/${ids.automation}`, state: "Automation editor: group picker", steps: [tap(/^Group$/)] }),
    spec({ key: "automation-add-step", covers: ["ItemPicker"], route: `/automations/${ids.automation}`, state: "Automation editor: add step picker", steps: [tap(/^Add step/)], big: true }),
    spec({ key: "automations-delete", covers: ["AutomationsListPanel"], route: "/automations", state: "Automations: delete confirmation", steps: [tap(/^Delete automation/)], big: true }),
    spec({ key: "automations-row-actions", covers: ["AutomationsListPanel"], route: "/automations", state: "Automations: row actions", steps: [tap(/^Disable automation/)] }),
    spec({ key: "runs-filter-empty", covers: ["AllRunsPanel"], route: "/automations/runs", state: "All runs: filtered to nothing", steps: [tap(/^Waiting/)] }),
    spec({ key: "runs-of-automation-filter", covers: ["RunsPage"], route: `/automations/${ids.automationWithRun}/runs`, state: "Runs of one automation: filtered", steps: [tap(/^Canceled/)] }),
    spec({ key: "environment-fields", covers: ["EnvironmentFieldsDialog"], route: "/systems/environments", state: "Environments: fields of one environment", steps: [tap(/^View fields of Canary/)], big: true }),
    spec({ key: "environment-assign", covers: ["AssignMenu"], route: "/systems/environments", state: "Environments: attach a system (menu)", steps: [tap(/^Attach a system to Canary/)] }),
    spec({ key: "group-members", covers: ["MembershipChips"], route: "/systems/groups", state: "Groups: members of a group (list)", steps: [tap(/systems?, show list/)] }),
    spec({ key: "dashboard-add-menu", covers: ["AddMenu"], route: `/dashboards/${ids.dashboard}`, state: "Dashboard editor: add menu", steps: [tap(/^Edit$/), tap(/^Add$/)] }),
    spec({ key: "dashboard-widget-picker", covers: ["WidgetPickerDialog", "AddMenu"], route: `/dashboards/${ids.dashboard}`, state: "Dashboard editor: widget picker", steps: [tap(/^Edit$/), tap(/^Add$/), tap(/widget/i)], big: true }),
    spec({ key: "dashboard-panel-menu", covers: ["DashboardPanel"], route: `/dashboards/${ids.dashboard}`, state: "Dashboard: panel menu", steps: [tap(/^Panel menu/)] }),
    spec({ key: "dashboard-pin-menu", covers: ["HomePinMenu"], route: `/dashboards/${ids.dashboard}`, state: "Dashboard: pin to home menu", steps: [tap(/^Pin to home/)] }),
    spec({ key: "dashboard-time-range", covers: ["TimeControls"], route: `/dashboards/${ids.dashboard}`, state: "Dashboard: time range popover", steps: [tap(/^Time range/)] }),
    spec({ key: "dashboards-pin-for-me", covers: ["PinDashboardsDialog"], route: "/dashboards", state: "Dashboards: pin dashboards", steps: [tap(/^Pin to home/)] }),
    spec({ key: "home-customize", covers: ["HomeRoute"], route: "/", state: "Home: customize home sections", steps: [tap(/^Customize home/)] }),
    spec({ key: "right-panel-assistant", covers: ["RightPanel"], route: "/", state: "Shell: assistant side panel", steps: [tap(/^Assistant$/)], big: true }),
    spec({ key: "breadcrumb-more", covers: ["ShellBreadcrumbs"], route: `/health-checks/${ids.check}/systems/${ids.system}/runs/${ids.run}`, state: "Deep page: collapsed breadcrumb menu", steps: [tap(/more:/)] }),
    spec({ key: "time-range", covers: ["TimeRangeControl"], route: "/signals/logs", state: "Signals: time range popover", steps: [tap(/^Time range/)] }),
    spec({ key: "hc-system-overrides", covers: ["SystemOverridesSheet"], route: `/health-checks/${ids.check}`, state: "Health check editor: per-system settings sheet", steps: [tap(/Same as check/)], big: true }),
    spec({ key: "logs-pattern-new", covers: ["PatternBuilderDialog"], route: `/signals/logs/streams/${ids.logStream}`, state: "Log stream: new pattern dialog", steps: [tap(/^Patterns$/), tap(/^New pattern/)], big: true }),
    spec({ key: "logs-pattern-delete", covers: ["PatternsTab"], route: `/signals/logs/streams/${ids.logStream}`, state: "Log stream: delete pattern (confirmation)", steps: [tap(/^Patterns$/), tap(/^Delete pattern/)], big: true }),
    spec({ key: "logs-pattern-mute", covers: ["MutePatternDialog"], route: `/signals/logs/streams/${ids.logStream}`, state: "Log stream: mute pattern dialog", steps: [tap(/^Patterns$/), tap(/^Mute/)], big: true }),
    spec({ key: "logs-settings-danger", covers: ["logstreamSettingsTab"], route: `/signals/logs/streams/${ids.logStream}`, state: "Log stream settings: delete stream", steps: [tap(/^Settings$/), tap(/^Delete stream/)], big: true }),
    spec({ key: "metrics-settings-danger", covers: ["metricstreamSettingsTab"], route: `/signals/metrics/streams/${ids.metricStream}`, state: "Metric stream settings: delete stream", steps: [tap(/^Settings$/), tap(/^Delete stream/)], big: true }),
    spec({ key: "metrics-metric-picker", covers: ["MetricCombobox"], route: `/signals/metrics/streams/${ids.metricStream}`, state: "Metric stream: metric picker", steps: [tap(/^Metrics$/), tap(/^Metric$/)] }),
    spec({ key: "traces-settings-danger", covers: ["tracestreamSettingsTab"], route: `/signals/traces/streams/${ids.traceStream}`, state: "Trace stream settings: delete stream", steps: [tap(/^Settings$/), tap(/^Delete stream/)], big: true }),
    spec({ key: "traces-span-sheet", covers: ["TraceView"], route: `/signals/traces/streams/${ids.traceStream}`, state: "Trace stream: span detail sheet", steps: [tap(/^Traces$/), tapText(/GET|POST|\//)], big: true }),
    spec({ key: "signals-add-filter", covers: ["SignalsFilterBar"], route: "/signals/logs", state: "Signals: add filter popover", steps: [tap(/^Add filter/)] }),
    spec({ key: "source-rotate", covers: ["RotateSecretDialog"], route: "/settings/telemetry/sources", state: "Telemetry sources: rotate token dialog", steps: [tap(/^Rotate source token/)], big: true }),
    spec({ key: "stream-create", covers: ["CreateStreamDialog"], route: "/settings/telemetry/log-streams", state: "Telemetry: new stream dialog", steps: [tap(/^New /)], big: true }),
    spec({ key: "plugins-install-preview", covers: ["InstallPluginPage"], route: "/settings/plugins/install", state: "Install plugin: preview install", steps: [tap(/^Preview install/)], big: true }),
    spec({ key: "script-packages-add", covers: ["PackageNameCombobox", "PackageVersionCombobox"], route: "/settings/script-packages", state: "Script packages: add package", steps: [tap(/^Add$/)], big: true }),
    spec({ key: "storage-cleanup", covers: ["StorageOverviewPage"], route: "/settings/storage", state: "Storage: clean up unused files (confirmation)", steps: [tap(/^Clean up unused files/)], big: true }),
    spec({ key: "tip-popover", covers: ["Tip"], route: "/settings/gitops", state: "A tip popover (GitOps)", steps: [tap(/^Show tip:/)] }),
    spec({ key: "voice-node-sheet", covers: ["NodeSheet"], route: `/settings/voice/builder/${ids.flow}`, state: "Call flow builder: step editor sheet", steps: [tapText(/^Ask for a key$/)], big: true }),
    spec({ key: "voice-flow-delete", covers: ["VoiceSettingsPage"], route: "/settings/voice", state: "Voice: delete call flow (confirmation)", steps: [tap(/^Delete/)], big: true }),
    spec({ key: "hc-http-add-step", covers: ["AddStep"], route: `/health-checks/${ids.check}`, state: "HTTP check: add step dialog", steps: [tap(/^Add step/)], big: true }),
    spec({ key: "hc-browser-import", covers: ["BrowserStepsEditor"], route: `/health-checks/${ids.browserCheck}`, state: "Browser check: import a Chrome recording", steps: [tap(/Import/)], big: true }),
    spec({ key: "hc-browser-export", covers: ["ExportDialog"], route: `/health-checks/${ids.browserCheck}`, state: "Browser check: export as a Chrome recording", steps: [tap(/Export/)], big: true }),
    spec({ key: "hc-push-endpoints", covers: ["PushEndpointsSection"], route: `/health-checks/${ids.pushCheck}`, state: "Push check: endpoint URL actions", steps: [tap(/^Rotate URL/)], big: true }),
  ];
  return out;
}

export function dialogEntries({ ids }: { ids: Record<string, string | undefined> }): QaEntry[] {
  return dialogSpecs({ ids }).map((s) => ({
    area: AREAS[areaOf({ route: s.route, name: `dlg2-${s.key}` })],
    name: `dlg2-${s.key}`,
    route: s.route,
    state: s.state,
    variants: s.big ? D : M,
    kind: "dialog" as const,
    covers: s.covers.map((k) => COMPONENT_FILES[k]),
    pre: seq(...s.steps),
  }));
}
