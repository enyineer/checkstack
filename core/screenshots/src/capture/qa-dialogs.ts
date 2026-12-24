import type { Page } from "@playwright/test";
import { AREAS, areaOf } from "./qa-areas.ts";
import { SHOP_RECORDING, assistantToolTurn, stubAssistantTurn, stubBrowserRuntime, stubChatLink, stubInstallPreview, stubPackageRegistry, stubUsageDecision } from "./qa-mocks.ts";
import type { QaEntry, Variant } from "./qa-shoot.ts";

/** The dialog / sheet / popover / confirmation / menu components of the frontends, by short key. */
export const COMPONENT_FILES = {
  MemoryList: "core/ai-frontend/src/components/MemoryList.tsx",
  SystemMemoryButton: "core/ai-frontend/src/components/SystemMemoryButton.tsx",
  AssistantConversation: "core/ai-frontend/src/components/AssistantConversation.tsx",
  ChangeList: "core/ai-frontend/src/components/ChangeList.tsx",
  SkillPicker: "core/ai-frontend/src/components/SkillPicker.tsx",
  SkillsPage: "core/ai-frontend/src/pages/SkillsPage.tsx",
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
  UserAccessSheet: "core/auth-frontend/src/components/access/UserAccessSheet.tsx",
  RolesCell: "core/auth-frontend/src/components/RolesCell.tsx",
  TeamsTab: "core/auth-frontend/src/components/TeamsTab.tsx",
  UserSessionsDialog: "core/auth-frontend/src/components/sessions/UserSessionsDialog.tsx",
  AutomationGroupCombobox: "core/automation-frontend/src/components/AutomationGroupCombobox.tsx",
  AutomationEditPage: "core/automation-frontend/src/pages/AutomationEditPage.tsx",
  EventCheckDialog: "core/automation-frontend/src/components/EventCheckDialog.tsx",
  RunNowDialog: "core/automation-frontend/src/components/RunNowDialog.tsx",
  ItemPicker: "core/automation-frontend/src/editor/ItemPicker.tsx",
  AutomationsListPanel: "core/automation-frontend/src/pages/AutomationsListPanel.tsx",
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
  useReplaceSourceSecret: "core/telemetry-frontend/src/components/useReplaceSourceSecret.tsx",
  SignalsFilterBar: "core/telemetry-frontend/src/pages/signals/SignalsFilterBar.tsx",
  Tip: "core/tips-frontend/src/components/Tip.tsx",
  TraceView: "core/tracestream-frontend/src/components/TraceView.tsx",
  tracestreamSettingsTab: "core/tracestream-frontend/src/components/tabs/SettingsTab.tsx",
  ConsentDialog: "core/usage-reporting-frontend/src/components/ConsentDialog.tsx",
  CallFlowsSection: "core/voice-frontend/src/components/CallFlowsSection.tsx",
  NodeSheet: "core/voice-frontend/src/flow-editor/NodeSheet.tsx",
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

/** Click a control by CSS selector: for controls without a name, or a name shared with the navigation. */
export const press = (selector: string, { nth = 0 }: { nth?: number } = {}): Step => async (page) => {
  await page.locator(selector).locator("visible=true").nth(nth).click({ timeout: 9000 });
  await page.waitForTimeout(800);
};

/** A narrow screen shows the span details in a sheet, once a span is chosen. */
const openSpan: Step = async (page) => {
  if ((page.viewportSize()?.width ?? 0) >= 768) return;
  await page.locator("main").getByRole("button", { name: /payments|POST/ }).first().click({ timeout: 9000 });
  await page.waitForTimeout(800);
};

/** Click a button of the page itself by its (start of the) name. */
export const mainButton = (name: RegExp): Step => async (page) => {
  await page.locator("main").getByRole("button", { name }).first().click({ timeout: 9000 });
  await page.waitForTimeout(800);
};

/** Open a collapsed section of Home (it stays as it is when it is open). */
const expandSection = (name: RegExp): Step => async (page) => {
  const header = page.locator("main").getByRole("button", { name, expanded: false }).first();
  if (await header.isVisible().catch(() => false)) await header.click();
  await page.waitForTimeout(600);
};

/** Fill the first visible field the selector finds. */
export const fill = (selector: string, value: string): Step => async (page) => {
  await page.locator(selector).locator("visible=true").first().fill(value, { timeout: 9000 });
  await page.waitForTimeout(500);
};

/** Open the "More actions" menu of one row and choose an entry. */
export const rowMenu = (row: string, entry: RegExp): Step => async (page) => {
  await tap(new RegExp(`^More actions for ${row}`))(page);
  await page.getByRole("menuitem", { name: entry }).first().click({ timeout: 9000 });
  await page.waitForTimeout(800);
};

/** A tab of the page itself (the sidebar has links with the same names). */
export const tab = (name: string): Step => press(`main [role=tab]:has-text("${name}")`);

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
  /** The control exists on a wide screen only (a phone has another one). */
  desktopOnly?: boolean;
  /** Request stubs, set before the page loads. */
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
    spec({ key: "system-memory-sheet", covers: ["SystemMemoryButton"], route: `${sys}/settings`, state: "System settings: assistant memory sheet", steps: [tap(/^Show what the assistant remembers/)], big: true }),
    spec({ key: "explain-access-user", covers: ["ExplainAccessLink", "UsersTab", "UserAccessSheet"], route: "/settings/access/users", state: "Users: what can this user do (explain access)", steps: [tap(/^View access Amara Osei/)], big: true }),
    spec({ key: "user-sessions", covers: ["UserSessionsDialog"], route: "/settings/access/users", state: "Users: sessions of a user", steps: [rowMenu("Amara Osei", /^View sessions/)], big: true }),
    spec({ key: "user-delete", covers: ["UsersTab"], route: "/settings/access/users", state: "Users: delete confirmation", steps: [rowMenu("Amara Osei", /^Delete/)], big: true }),
    spec({ key: "user-edit-roles", covers: ["UsersTab", "RolesCell"], route: "/settings/access/users", state: "Users: edit roles dialog", steps: [tap(/^Edit roles of Amara Osei/)], big: true }),
    spec({ key: "role-delete", covers: ["RolesTab"], route: "/settings/access/roles", state: "Roles: delete confirmation", steps: [rowMenu("GitOps deployer", /^Delete/)], big: true }),
    spec({ key: "managed-by", covers: ["ResourceManagedBy"], route: `/incidents/${ids.incidentActive}`, state: "Incident: who can act on this (popover)", steps: [tap(/^Show who can act on this/)] }),
    spec({ key: "my-session-revoke", covers: ["MySessionsCard"], route: "/settings/profile", state: "Profile: sign out a browser (confirmation)", steps: [tap(/^Sign out Chrome/)], big: true }),
    spec({ key: "team-channel-remove", covers: ["TeamChannelsSection"], route: "/settings/profile", state: "Profile: delete a team channel (confirmation)", steps: [tap(/^Delete payments-oncall/)], big: true }),
    spec({ key: "team-edit", covers: ["TeamsTab"], route: "/settings/access/teams", state: "Teams: edit a team", steps: [tap(/^Edit Payments$/)], big: true }),
    spec({ key: "event-check", covers: ["EventCheckDialog", "AutomationEditPage"], route: `/automations/${ids.automation}`, state: "Automation editor: would it have run for something that happened", steps: [press('main button[aria-label="More actions"], main button:text-is("More actions")'), tap(/^Check an event/)], big: true }),
    spec({ key: "skill-picker", covers: ["SkillPicker"], route: "/assistant", state: "Assistant: choose a skill", steps: [tap(/^Choose a skill/)], big: true }),
    spec({ key: "skill-delete", covers: ["SkillsPage"], route: "/automations/assistant/skills", state: "Assistant skills: delete an own skill (confirmation)", steps: [tapText(/^Write an incident update/), tap(/^Delete$/)], big: true }),
    spec({ key: "team-systems-remove", covers: ["TeamSystemsSection", "UserPickerCombobox"], route: "/settings/access/teams", state: "Team detail: systems and member picker", steps: [press('main a:has-text("Payments")')] }),
    spec({ key: "automation-run-now", covers: ["RunNowDialog"], route: `/automations/${ids.automation}`, state: "Automation editor: run now dialog", steps: [tap(/^Run now/)], big: true }),
    spec({ key: "automation-blockers", covers: ["AutomationEditPage"], route: "/automations/new/blank", state: "Automation editor: what to fix before saving", steps: [tap(/^Create automation/)] }),
    spec({ key: "automation-group", covers: ["AutomationGroupCombobox"], route: `/automations/${ids.automation}`, state: "Automation editor: group picker", steps: [tap(/^Clear group/)] }),
    spec({ key: "automation-add-step", covers: ["ItemPicker"], route: `/automations/${ids.automation}`, state: "Automation editor: add step picker", steps: [tap(/^Add step/)], big: true }),
    spec({ key: "automations-delete", covers: ["AutomationsListPanel"], route: "/automations", state: "Automations: delete confirmation", steps: [tap(/^More actions for Broken/), tap(/^Delete/)], big: true }),
    spec({ key: "automations-row-actions", covers: ["AutomationsListPanel"], route: "/automations", state: "Automations: row menu", steps: [tap(/^More actions for Broken/)] }),
    spec({ key: "runs-filter-empty", covers: ["AutomationsListPanel"], route: "/automations/runs", state: "All runs: filtered to nothing", steps: [tap(/^Filter by status/), tap(/^Waiting/)] }),
    spec({ key: "runs-of-automation-filter", covers: ["AutomationsListPanel"], route: `/automations/${ids.automationWithRun}/runs`, state: "Runs of one automation: filtered", steps: [tap(/^Filter by status/), tap(/^Canceled/)] }),
    spec({ key: "environment-fields", covers: ["EnvironmentFieldsDialog"], route: "/systems/environments", state: "Environments: fields of one environment", steps: [tap(/^View fields of Canary/)], big: true }),
    spec({ key: "environment-assign", covers: ["AssignMenu"], route: "/systems/environments", state: "Environments: attach a system (menu)", steps: [tap(/^Attach a system to Canary/)] }),
    spec({ key: "group-members", covers: ["MembershipChips"], route: "/systems/groups", state: "Groups: members of a group (list)", steps: [tap(/systems?, show list/)] }),
    spec({ key: "dashboard-add-menu", covers: ["AddMenu"], route: `/dashboards/${ids.dashboard}`, state: "Dashboard editor: add menu", steps: [tap(/^Edit$/), tap(/^Add$/)] }),
    spec({ key: "dashboard-widget-picker", covers: ["WidgetPickerDialog", "AddMenu"], route: `/dashboards/${ids.dashboard}`, state: "Dashboard editor: widget picker", steps: [tap(/^Edit$/), tap(/^Add$/), tap(/^Ready-made panel/)], big: true }),
    spec({ key: "dashboard-panel-menu", covers: ["DashboardPanel"], route: `/dashboards/${ids.dashboard}`, state: "Dashboard: panel menu", steps: [tap(/^Panel menu/)] }),
    spec({ key: "dashboard-pin-menu", covers: ["HomePinMenu"], route: `/dashboards/${ids.dashboard}`, state: "Dashboard: pin to home menu", steps: [tap(/^(Pin to home|Pinned|Unpin)/)] }),
    spec({ key: "dashboard-time-range", covers: ["TimeControls"], route: `/dashboards/${ids.dashboard}`, state: "Dashboard: time range popover", steps: [tap(/^Time range/)] }),
    spec({ key: "dashboards-pin-for-me", covers: ["PinDashboardsDialog"], route: "/", state: "Home: pin dashboards for me", steps: [expandSection(/^Your dashboards/), tap(/^Add another dashboard/)], big: true }),
    spec({ key: "dashboards-pin-for-everyone", covers: ["GlobalPinsDialog"], route: "/", state: "Home: pin dashboards for everyone", steps: [press('button:text-is("Your dashboards")'), tap(/for everyone/)], big: true }),
    spec({ key: "home-customize", covers: ["HomeRoute"], route: "/", state: "Home: customize home sections", steps: [tap(/^Customize home/)] }),
    spec({ key: "right-panel-assistant", covers: ["RightPanel"], route: "/", state: "Shell: assistant side panel", steps: [tap(/^Assistant$/)], big: true }),
    spec({ key: "breadcrumb-more", covers: [], route: `/systems/${ids.liveSystem}`, state: "System in four groups: the breadcrumb's menu with the other groups", steps: [tap(/more:/)], desktopOnly: true }),
    spec({ key: "time-range", covers: ["TimeRangeControl"], route: "/signals/logs", state: "Signals: time range popover", steps: [tap(/^Time range/)] }),
    spec({ key: "hc-system-overrides", covers: ["SystemOverridesSheet"], route: `/health-checks/${ids.liveHttp}`, state: "Health check editor: per-system settings sheet", steps: [tap(/^Settings orders-api/)], big: true }),
    spec({ key: "logs-pattern-new", covers: ["PatternBuilderDialog"], route: `/signals/logs/streams/${ids.logStream}`, state: "Log stream: new pattern dialog", steps: [tap(/^Patterns$/), tap(/^New pattern/)], big: true }),
    spec({ key: "logs-pattern-delete", covers: ["PatternsTab"], route: `/signals/logs/streams/${ids.logStream}`, state: "Log stream: delete an own pattern (confirmation)", steps: [tap(/^Patterns$/), tap(/^More actions for upstream timeout calling <service>/), tap(/^Delete/)], big: true }),
    spec({ key: "logs-pattern-mute", covers: ["MutePatternDialog"], route: `/signals/logs/streams/${ids.logStream}`, state: "Log stream: mute pattern dialog", steps: [tap(/^Patterns$/), tap(/^More actions/), tap(/^Mute/)], big: true }),
    spec({ key: "logs-settings-danger", covers: ["logstreamSettingsTab"], route: `/signals/logs/streams/${ids.logStream}`, state: "Log stream settings: delete stream (confirmation)", steps: [tab("Settings"), tap(/^Delete stream/)], big: true }),
    spec({ key: "metrics-settings-danger", covers: ["metricstreamSettingsTab"], route: `/signals/metrics/streams/${ids.metricStream}`, state: "Metric stream settings: delete stream (confirmation)", steps: [tab("Settings"), tap(/^Delete stream/)], big: true }),
    spec({ key: "metrics-metric-picker", covers: ["MetricCombobox"], route: `/signals/metrics/streams/${ids.metricStream}`, state: "Metric stream: metric picker", steps: [press("input[aria-label=Metric]"), async (p) => { await p.keyboard.type("h"); }] }),
    spec({ key: "traces-settings-danger", covers: ["tracestreamSettingsTab"], route: `/signals/traces/streams/${ids.traceStream}`, state: "Trace stream settings: delete stream (confirmation)", steps: [tab("Settings"), tap(/^Delete stream/)], big: true }),
    spec({ key: "traces-span-sheet", covers: ["TraceView"], route: `/signals/traces/streams/${ids.traceStream}`, state: "Trace stream: span detail sheet", steps: [tap(/^Traces$/), tapText(/GET|POST|\//), openSpan], big: true }),
    spec({ key: "signals-add-filter", covers: ["SignalsFilterBar"], route: "/signals/logs", state: "Signals: add filter popover", steps: [tap(/^Add filter/)] }),
    spec({ key: "source-rotate", covers: ["useReplaceSourceSecret"], route: "/settings/telemetry/sources", state: "Telemetry sources: replace token (confirmation)", steps: [tap(/^More actions/), tap(/^Replace token/)], big: true }),
    spec({ key: "stream-create", covers: ["CreateStreamDialog"], route: "/settings/telemetry/log-streams", state: "Telemetry: new stream dialog", steps: [tap(/^New /)], big: true }),
    spec({ key: "plugins-install-preview", covers: ["InstallPluginPage"], route: "/settings/plugins/install", state: "Install plugin: preview before installing (confirmation)", steps: [fill('input[placeholder="@scope/my-plugin-backend"]', "@acme/healthcheck-rabbitmq-backend"), tap(/^Preview install/)], big: true, mock: stubInstallPreview }),
    spec({ key: "script-packages-add", covers: ["PackageNameCombobox"], route: "/settings/script-packages", state: "Script packages: package suggestions", steps: [fill('input[placeholder="lodash"]', "lodash")], big: true, mock: stubPackageRegistry }),
    spec({ key: "script-packages-version", covers: ["PackageVersionCombobox"], route: "/settings/script-packages", state: "Script packages: version suggestions", steps: [fill('input[placeholder="lodash"]', "lodash"), tap(/^lodash/), press('input[placeholder="4.17.21"]')], mock: stubPackageRegistry }),
    spec({ key: "storage-cleanup", covers: ["StorageOverviewPage"], route: "/settings/storage", state: "Storage: clean up unused files (confirmation)", steps: [tap(/^Clean up unused files/)], big: true }),
    spec({ key: "tip-popover", covers: ["Tip"], route: "/settings/gitops", state: "A tip popover (GitOps)", steps: [tap(/^Show tip:/)] }),
    spec({ key: "voice-node-sheet", covers: ["NodeSheet"], route: `/settings/voice/builder/${ids.flow}`, state: "Call flow builder: step editor sheet", steps: [async (p) => { const phone = p.getByRole("button", { name: /^Edit Ask for a key/ }); await ((await phone.first().isVisible()) ? phone.first().click() : p.locator(".react-flow__node").filter({ hasText: "Ask for a key" }).first().click({ timeout: 9000 })); await p.waitForTimeout(800); }], big: true }),
    spec({ key: "voice-flow-delete", covers: ["CallFlowsSection"], route: "/settings/voice/flows", state: "Voice: delete call flow (confirmation)", steps: [rowMenu("Weekend alert call", /^Delete/)], big: true }),
    spec({ key: "hc-http-add-step", covers: ["AddStep"], route: `/health-checks/${ids.liveSteps}`, state: "Multi-step HTTP check: add step dialog", steps: [press('main button:text-is("Add step")')], big: true }),
    spec({ key: "hc-http-body-insert", covers: ["BodyEditor", "SecretPicker"], route: `/health-checks/${ids.liveSteps}`, state: "Multi-step HTTP check: insert a variable or secret into the body", steps: [tap(/^Log in/), press('button[aria-label="Insert variable"], button:text-is("Insert variable")')] }),
    spec({ key: "hc-http-secret-picker", covers: ["SecretPicker"], route: `/health-checks/${ids.liveSteps}`, state: "Multi-step HTTP check: secret picker of the URL", steps: [tap(/^Log in/), tap(/^Insert secret into URL/)] }),
    spec({ key: "hc-browser-import", covers: ["BrowserStepsEditor"], route: `/health-checks/${ids.liveBrowser}`, state: "Browser check: paste a Chrome recording", steps: [tap(/^Import recording/), tap(/^Paste recording/)], big: true }),
    spec({ key: "hc-browser-import-review", covers: ["ImportReviewSheet"], route: `/health-checks/${ids.liveBrowser}`, state: "Browser check: review an imported recording", steps: [tap(/^Import recording/), tap(/^Paste recording/), fill("[role=dialog] textarea", SHOP_RECORDING), press('[role=dialog] button:text-is("Import")')], big: true }),
    spec({ key: "hc-browser-pick-on-page", covers: ["SnapshotPicker"], route: `/health-checks/${ids.liveBrowser}`, state: "Browser check: pick an element on the page", steps: [tap(/^2\. Click/), tap(/^Pick on page/), async (p) => { await p.waitForTimeout(1200); }], big: true, mock: (p) => stubBrowserRuntime({ page: p, outcome: "snapshot" }) }),
    spec({ key: "hc-browser-export", covers: ["ExportDialog"], route: `/health-checks/${ids.liveBrowser}`, state: "Browser check: export as a Chrome recording", steps: [tap(/^Export as a Chrome recording/)], big: true }),
    spec({ key: "hc-push-endpoints", covers: ["SystemOverridesSheet"], route: `/health-checks/${ids.pushCheck}`, state: "Push check: ping URL of one system (sheet)", steps: [tap(/^Settings auth-service/)], big: true }),
    spec({ key: "hc-push-rotate", covers: ["PushEndpointsSection"], route: `/health-checks/${ids.pushCheck}`, state: "Push check: replace the ping URL (confirmation)", steps: [tap(/^Settings auth-service/), tap(/^Replace URL/)], big: true }),
    spec({ key: "gitops-orphan-delete", covers: ["ProvenanceStatus"], route: "/settings/gitops/status", state: "GitOps sync status: delete something that is no longer in Git (confirmation)", steps: [tap(/^More actions for Bulk service 01/), tap(/^Delete/)], big: true }),
    spec({ key: "oncall-override-remove", covers: ["OverridesSection"], route: `/oncall/schedules/${ids.scheduleWithOverride}`, state: "On-call schedule: delete an override (confirmation)", steps: [tap(/^Delete the override/)], big: true }),
    spec({ key: "link-request-approve", covers: ["LinkRequestsTab"], route: "/settings/access/link-requests", state: "Account link requests: approve (confirmation)", steps: [tap(/^Approve(?!d)/)], big: true }),
    spec({ key: "oauth-client-delete", covers: ["OAuthClientsCard"], route: "/settings/ai-tools", state: "Connected AI apps: delete a client (confirmation)", steps: [tap(/^Delete Claude Code/)], big: true }),
    spec({ key: "notification-subjects", covers: ["NotificationSubjects"], route: "/notifications", state: "Notification about many systems: the rest of the list", steps: [tap(/^\+\d+ more/)] }),
    spec({ key: "api-endpoint-send", covers: ["EndpointDetailPanel"], route: "/settings/developer/api", state: "API reference: sending a write request (confirmation)", steps: [tap(/^Endpoints$/), press('main button:has-text("catalog")'), tap(/reorderGroups/), press('button:has-text("Review and send")')], big: true }),
    spec({ key: "channel-invite", covers: ["ChannelIdentityAdminPanel"], route: "/settings/notification-routing/channel/notification-backstage.backstage", state: "Backstage channel: invite people (confirmation)", steps: [tap(/^Invite people/)], big: true }),
    spec({ key: "chat-link-code", covers: ["ChatAccountsSection"], route: `/settings/notifications/chat-accounts?linkChannel=${ids.system}`, state: "Link a chat account: enter the code", steps: [], big: true, mock: stubChatLink }),
    spec({ key: "chat-link-is-this-you", covers: ["ChatAccountsSection"], route: `/settings/notifications/chat-accounts?linkChannel=${ids.system}&linkClicker=notification-slack.slack:U04ALEXR`, state: "Link a chat account from a team channel: is this you", steps: [], big: true, mock: stubChatLink }),
    spec({ key: "usage-consent", covers: ["ConsentDialog"], route: "/", state: "First sign-in: choose what usage data to share", steps: [], big: true, mock: stubUsageDecision }),
    spec({ key: "assistant-diff", covers: ["ChangeList", "AssistantConversation"], route: "/assistant", state: "Assistant: the proposed change, expanded", steps: [fill('textarea[aria-label="Message the assistant"]', "Why does Orders API keep failing? Make it alert later."), tap(/^Send message/), tap(/^Open large view/)], big: true, mock: (p) => stubAssistantTurn({ page: p, chunks: assistantToolTurn() }) }),
  ];
  return out;
}

export function dialogEntries({ ids }: { ids: Record<string, string | undefined> }): QaEntry[] {
  return dialogSpecs({ ids }).map((s) => ({
    area: AREAS[areaOf({ route: s.route, name: `dlg2-${s.key}` })],
    name: `dlg2-${s.key}`,
    route: s.route,
    state: s.state,
    variants: s.desktopOnly ? ["desktop"] : s.big ? D : M,
    kind: "dialog" as const,
    covers: s.covers.map((k) => COMPONENT_FILES[k]),
    pre: seq(...s.steps),
    ...(s.mock ? { setup: s.mock } : {}),
    // The real window: a dialog is centered in the screen, not in the whole page.
    fixedWindow: true,
  }));
}
