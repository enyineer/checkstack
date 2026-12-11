import type { Page } from "@playwright/test";
import { resolveRoute } from "@checkstack/common";
import { triageRoutes } from "@checkstack/triage-common";
import type { SeedRefs } from "../seed/types.ts";
import { AI_CHAT_TITLE } from "../seed/ai-chat.ts";

/**
 * One screenshot: where to go, what to do once there, and how to frame it.
 *
 * `route` is app-relative (the browser context carries the baseURL). Detail
 * routes are built from {@link SeedRefs} so they point at the richest seeded
 * example. `preActions` open drawers / switch tabs / trigger overlays before
 * the frame. `clipSelector` shoots a single element; otherwise the fixed
 * viewport is captured (or the full page when `fullPage`).
 */
export interface Shot {
  name: string;
  route: string;
  preActions?: (page: Page) => Promise<void>;
  clipSelector?: string;
  fullPage?: boolean;
  settleMs?: number;
}

/**
 * Click a tab by its (case-insensitive, partial) accessible name. Tabs render
 * inconsistently (role=tab, or a plain button/link), so we try each in turn
 * with a short timeout and never fail the shot if none matches.
 */
function clickTab(name: RegExp): (page: Page) => Promise<void> {
  return async (page) => {
    for (const role of ["tab", "button", "link"] as const) {
      const target = page.getByRole(role, { name }).first();
      try {
        await target.click({ timeout: 4000 });
        await page.waitForTimeout(400);
        return;
      } catch {
        // try the next role
      }
    }
  };
}

/** Dismiss any open tip banners (e.g. the dashboard welcome card). */
async function dismissTips(page: Page): Promise<void> {
  const buttons = page.getByRole("button", { name: /dismiss tip/i });
  for (let i = (await buttons.count()) - 1; i >= 0; i--) {
    await buttons.nth(i).click().catch(() => {});
  }
  await page.waitForTimeout(300);
}

/**
 * Expand every collapsed catalog group. Groups collapse when all their members
 * are healthy. Each group header is a button whose accessible name ends in
 * "N systems"; we scope to those (a bare `aria-expanded` selector also matches
 * the Help / bell / filter controls and would pop those open instead), and
 * click each one that is still collapsed exactly once.
 */
async function expandCatalogGroups(page: Page): Promise<void> {
  // `(?<!\d)`: the count starts at the start of its digit run (a start inside
  // the run fails exactly when the run's own start does).
  const headers = page.getByRole("button", { name: /(?<!\d)\d+\s+systems?$/i });
  const count = await headers.count();
  for (let i = 0; i < count; i++) {
    const header = headers.nth(i);
    if ((await header.getAttribute("aria-expanded")) === "false") {
      await header.click().catch(() => {});
      await page.waitForTimeout(120);
    }
  }
}

/**
 * Open the collector config in the health-check IDE. The editor is a tree +
 * panel (no tabs): clicking the collector's tree node swaps the right panel to
 * its Configuration + Assertions form. The node label is the raw collector id
 * until the async collectors query resolves, then becomes "HTTP request" - so
 * waiting for that human label guarantees the panel will populate (a click
 * before it resolves leaves an empty pane).
 */
async function openCollectorConfig(page: Page): Promise<void> {
  const node = page.getByRole("button", { name: "HTTP request", exact: true });
  await node.waitFor({ timeout: 10_000 }).catch(() => {});
  await node.click().catch(() => {});
  await page
    .getByText("Configuration", { exact: false })
    .first()
    .waitFor({ timeout: 6000 })
    .catch(() => {});
  await page.waitForTimeout(400);
}

/**
 * Open Settings > Wall links > New wall link, switch to the Dashboard view, type
 * a name and pick the seeded dashboard, so the dialog is captured filled in.
 */
async function openDashboardWallLinkDialog(page: Page): Promise<void> {
  await page.getByRole("button", { name: "New wall link" }).first().click();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.locator("#wall-link-name").fill("Lobby TV");
  // The dashboard picker is the dialog's first combobox in the Dashboard view
  // (the expiry select is the second).
  const picker = page.getByRole("dialog").getByRole("combobox").first();
  await picker.waitFor({ state: "visible" });
  await picker.click();
  await page.getByRole("option").first().click();
  await page.waitForTimeout(400);
}

/**
 * Open the top bar's notification bell popover. The bell is an icon-only
 * button (no accessible name), so it is found by its lucide icon class.
 */
async function openNotificationBell(page: Page): Promise<void> {
  await page
    .locator("button:has(svg.lucide-bell)")
    .first()
    .click({ timeout: 6000 })
    .catch(() => {});
  await page.waitForTimeout(600);
}

/**
 * The curated marketing/README screenshot set. Grouped by product area; each
 * name is the output filename stem. Kept intentionally comprehensive - every
 * major surface plus the newer ones that have no screenshot today (AI chat,
 * automations, script sandbox, health-check run history + chart drawer).
 */
export function buildShots(refs: SeedRefs): Shot[] {
  return [
    // ── Overview ──────────────────────────────────────────────────────────
    // Home: the triage list with the task strip filled (follow-ups,
    // maintenance, on-call). `scope=all` so every seeded system shows.
    {
      name: "home-triage",
      route: "/?scope=all",
      preActions: dismissTips,
      settleMs: 1500,
    },
    { name: "catalog-overview", route: "/systems", preActions: expandCatalogGroups },
    { name: "system-detail", route: `/systems/${refs.systemId}` },

    // ── Health checks ─────────────────────────────────────────────────────
    { name: "healthcheck-strategies", route: "/health-checks/new" },
    {
      name: "healthcheck-ide",
      route: `/health-checks/${refs.configurationId}`,
      // Open the collector's Configuration + Assertions view (more meaningful
      // than the default General node).
      preActions: openCollectorConfig,
      settleMs: 1500,
    },
    { name: "healthcheck-config", route: "/health-checks" },
    {
      name: "healthcheck-run-history",
      // Deep-link a selected run (trailing path segment) so the master-detail
      // shows the run's charts on the right instead of the empty placeholder.
      route: `/health-checks/${refs.configurationId}/systems/${refs.systemId}/runs/${refs.historyRunId}`,
      preActions: async (page) => {
        await page
          .getByRole("tab", { name: /chart/i })
          .first()
          .waitFor({ timeout: 6000 })
          .catch(() => {});
      },
      settleMs: 1800,
    },
    {
      name: "healthcheck-drawer",
      route: `/systems/${refs.systemId}`,
      // Open the health-check detail slide-over (the chart kit) by clicking the
      // flagship check card, which calls onSelect to mount the drawer.
      preActions: async (page) => {
        await page
          .getByText("Checkout API health", { exact: false })
          .first()
          .click()
          .catch(() => {});
        await page.waitForTimeout(1600);
      },
      settleMs: 1600,
    },

    // ── SLO ───────────────────────────────────────────────────────────────
    { name: "slo-dashboard", route: "/slos", settleMs: 1200 },
    { name: "slo-detail", route: `/slos/${refs.sloId}`, settleMs: 1200 },
    { name: "slo-editor", route: "/slos?action=create" },

    // ── Dependencies ──────────────────────────────────────────────────────
    {
      name: "dependency-map",
      route: "/systems/map",
      // Positions are seeded (see scenario NODE_POSITIONS); click Fit to
      // center/zoom the layered graph before the frame.
      preActions: async (page) => {
        await page
          .getByRole("button", { name: "Fit", exact: true })
          .click({ timeout: 4000 })
          .catch(() => {});
        await page.waitForTimeout(700);
      },
      settleMs: 1800,
    },

    // ── Incidents & maintenance ───────────────────────────────────────────
    { name: "incidents", route: "/incidents" },
    // The public status page during the active major incident: its banner and
    // service rows follow the same status rule as the signed-in app.
    {
      name: "status-page",
      route: `/statuspage/view/${refs.statusPageSlug}`,
      fullPage: true,
      settleMs: 1200,
    },
    { name: "incident-detail", route: `/incidents/${refs.incidentId}` },
    { name: "maintenance", route: "/maintenance" },
    {
      name: "maintenance-detail",
      route: `/maintenance/${refs.maintenanceId}`,
    },

    // ── AI & automation (currently un-screenshotted marketing features) ────
    // The AI chat is seeded with a fake conversation (see seed/ai-chat.ts) so it
    // shows a real transcript rather than the empty "not configured" state. The
    // page opens on the sidebar list (no deep-link URL for a conversation), so we
    // click the seeded conversation row to load its transcript before the frame.
    {
      name: "ai-chat",
      route: "/assistant",
      preActions: async (page) => {
        await page
          .getByText(AI_CHAT_TITLE, { exact: false })
          .first()
          .click()
          .catch(() => {});
        await page.waitForTimeout(1000);
      },
      settleMs: 1200,
    },
    { name: "automations", route: "/automations" },

    // ── Notifications & integrations ──────────────────────────────────────
    // The in-app feed is seeded with a populated inbox (see
    // seed/notifications-inbox.ts) so it shows real cards, not the empty state.
    { name: "notification-overview", route: "/notifications", settleMs: 1000 },
    // The Delivery schedule section: the enabled channels (seeded with fake,
    // never-contacted endpoints) with their digest modes, and quiet hours.
    {
      name: "notification-settings",
      route: "/settings/notifications/schedule",
      preActions: dismissTips,
      settleMs: 800,
    },
    { name: "integrations", route: "/settings/integrations" },

    // ── Wall links ────────────────────────────────────────────────────────
    // The create dialog on its Dashboard view (a name typed, a dashboard
    // picked), and the anonymous dashboard wall a link opens (kiosk mode: the
    // token travels in the URL fragment, and the page needs no sign-in).
    {
      name: "wall-link-create-dashboard",
      route: "/settings/wall-links",
      preActions: openDashboardWallLinkDialog,
      settleMs: 800,
    },
    {
      name: "wall-dashboard",
      route: `${resolveRoute(triageRoutes.routes.wall)}#${encodeURIComponent(refs.wallToken)}`,
      settleMs: 3000,
    },

    // ── GitOps ────────────────────────────────────────────────────────────
    // Providers/Sync-Status need a REAL reachable Git repo to look clean (a demo
    // repo yields a sync-error / empty state), so we show the two repo-independent
    // surfaces: the secrets store and the always-populated kind registry.
    {
      name: "gitops-secrets",
      route: "/settings/gitops",
      preActions: clickTab(/secret/i),
    },
    { name: "gitops-kinds", route: "/settings/kind-registry" },

    // ── Satellites ────────────────────────────────────────────────────────
    { name: "satellites", route: "/settings/satellites" },

    // ── Access control & admin ────────────────────────────────────────────
    {
      name: "auth-roles",
      route: "/settings/access",
      preActions: clickTab(/role|access/i),
    },
    { name: "auth-teams", route: "/settings/access/teams" },
    {
      name: "auth-strategies",
      route: "/settings/access",
      preActions: clickTab(/strateg/i),
    },
    {
      name: "auth-applications",
      route: "/settings/access",
      preActions: clickTab(/application/i),
    },
    { name: "profile", route: "/settings/profile" },

    // ── Platform & developer ──────────────────────────────────────────────
    { name: "api-docs", route: "/settings/developer", settleMs: 1200 },
    {
      name: "queue-config",
      route: "/settings/queue-and-cache",
      preActions: clickTab(/queue/i),
    },
    { name: "script-sandbox", route: "/settings/script-packages/sandbox" },
    { name: "announcements", route: "/settings/announcements" },
    {
      name: "command-palette",
      route: "/",
      preActions: async (page) => {
        await page.keyboard.press("Meta+k");
        await page.waitForTimeout(500);
        await page.keyboard.type("health");
        await page.waitForTimeout(400);
      },
    },

    // ── Legacy file names, refreshed for the new UI ───────────────────────
    // These names predate the redesign and were never in the manifest, so the
    // PNGs under assets/screenshots/ still showed the old UI. Each now captures
    // the equivalent screen of the current app under the SAME file name, so any
    // external link that points at them shows the new design. Management pages
    // were folded into their landing pages (a Configure mode or a create
    // dialog), so the *-management shots show that mode.
    { name: "catalog-management", route: "/systems?configure=1", settleMs: 1200 },
    { name: "incident-management", route: "/incidents?action=create", settleMs: 800 },
    { name: "maintenance-management", route: "/maintenance?action=create", settleMs: 800 },
    // The *-details names are the detail pages (their old URLs were renamed).
    { name: "incident-details", route: `/incidents/${refs.incidentId}` },
    { name: "maintenance-details", route: `/maintenance/${refs.maintenanceId}` },
    { name: "slo-details", route: `/slos/${refs.sloId}`, settleMs: 1200 },
    { name: "system-details", route: `/systems/${refs.systemId}` },
    // The old strategy picker grouped by category; it is now the create page.
    { name: "healthcheck-categories", route: "/health-checks/new" },
    // The old "Authentication Settings" tabs, now Settings > Access.
    {
      name: "applications",
      route: "/settings/access",
      preActions: clickTab(/application/i),
    },
    {
      name: "user-role-management",
      route: "/settings/access",
      preActions: clickTab(/users/i),
    },
    {
      name: "role-access-management",
      route: "/settings/access",
      preActions: clickTab(/role/i),
    },
    { name: "team-management", route: "/settings/access/teams" },
    { name: "profile-management", route: "/settings/profile" },
    {
      name: "queue-management",
      route: "/settings/queue-and-cache",
      preActions: clickTab(/queue/i),
    },
    { name: "integration-management", route: "/settings/integrations" },
    { name: "notifications-management", route: "/settings/notifications" },
    // In-app notifications: the feed page and the bell popover.
    { name: "in-app-notification-overview", route: "/notifications", settleMs: 1000 },
    {
      name: "in-app-notification-bell",
      route: "/",
      preActions: async (page) => {
        await dismissTips(page);
        await openNotificationBell(page);
      },
    },
    // The old picture was a Telegram client showing "System health critical" /
    // "restored" messages. That is a third-party app we cannot screenshot, so
    // the equivalent is the in-app feed of the same health notifications
    // (seeded: "Checkout API is unhealthy", "Search latency recovered"),
    // clipped to the list. The Telegram text itself comes from the
    // notification template.
    {
      name: "example-telegram-notification",
      route: "/notifications",
      clipSelector: "div.space-y-2:has(> div.group.relative)",
      settleMs: 1000,
    },
  ];
}
