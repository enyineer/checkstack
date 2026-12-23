import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Notifications & subscriptions area.
 *
 * Empty-state phase: this file is an `*.empty.spec.ts`, so it runs in the
 * boot-once `empty-state` project against the PRISTINE DB (booted and reset
 * once, before the parallel `chromium` phase), where only the admin user
 * exists. Because the inbox starts with no notifications and there are no
 * active subscriptions, these specs assert the page render + empty-state UI
 * for the inbox (`/notifications`), the settings page
 * (`/settings/notifications`) and the subscription manager
 * (`/settings/notifications/subscriptions`), plus the navbar notification bell. This file
 * CREATES NOTHING, so the empty-state assertions stay valid; meaningful
 * notification events are out of scope.
 *
 * Serial mode: the whole file shares one backend/DB, so empty-state
 * assertions are kept independent of any mutating action.
 */
test.describe.configure({ mode: "serial" });

test.describe("notifications & subscriptions", () => {
  test("inbox renders with the empty state when there are no notifications", async ({
    page,
  }) => {
    await page.goto("/notifications", { waitUntil: "load" });

    // The PageLayout title heading proves the inbox page mounted (not the
    // catch-all 404).
    await expect(
      page.getByRole("heading", { name: "Notifications" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("body")).not.toContainText("Page not found");

    // Empty DB -> the empty state speaks alone: there is nothing to summarize,
    // filter or mark as read, so none of those controls is drawn.
    await expect(page.getByText("No notifications yet", { exact: true })).toBeVisible();
    await expect(
      page.getByText(
        "No notifications yet. Follow a system, group or incident and what happens to it shows up here.",
      ),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark all read" })).toHaveCount(0);
  });

  test("an empty inbox points to what you follow instead of offering filters", async ({
    page,
  }) => {
    await page.goto("/notifications", { waitUntil: "load" });
    await expect(
      page.getByRole("heading", { name: "Notifications" }),
    ).toBeVisible({ timeout: 15_000 });

    const follow = page.getByRole("link", { name: "See what you follow" });
    await expect(follow).toBeVisible();
    await follow.click();
    await expect(page).toHaveURL(/\/settings\/notifications\/subscriptions$/);
  });

  test("settings page renders channels; what you follow lives on its own page", async ({
    page,
  }) => {
    await page.goto("/settings/notifications", { waitUntil: "load" });

    // Settings > Personal > Notification settings: the shell titles the page from its
    // descriptor and shows one tab per section.
    await expect(
      page.getByRole("heading", { name: "Notification settings", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("body")).not.toContainText("Page not found");

    // The first section (how the user is reached) is active by default.
    await expect(
      page.getByRole("tab", { name: "Your channels" }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("heading", { name: "Your channels" }),
    ).toBeVisible();

    // Following is its own section (kept at the old
    // `/settings/notifications/subscriptions` URL), so the channels view
    // does not render it.
    await expect(
      page.getByRole("heading", { name: "Everything", exact: true }),
    ).toHaveCount(0);

    // What the user follows (and "follow everything") render on the
    // section's own deep link.
    await page.getByRole("tab", { name: "Following" }).click();
    await expect(page).toHaveURL(/\/settings\/notifications\/subscriptions$/);
    await expect(
      page.getByRole("heading", { name: "Everything", exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("body")).not.toContainText("Page not found");

    // Empty DB -> nothing followed yet.
    await expect(page.getByText("You do not follow anything yet.")).toBeVisible();
  });

  test("notification routing shows delivery, retention and attempts sections for the admin", async ({
    page,
  }) => {
    // Organization-wide delivery channels, retention and the delivery
    // attempts inspector live on Settings > Organization > Notification
    // routing, not on the personal Notifications page.
    await page.goto("/settings/notification-routing", { waitUntil: "load" });
    await expect(
      page.getByRole("heading", { name: "Notification routing", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });

    await expect(
      page.getByRole("tab", { name: "Delivery channels" }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("heading", { name: "Delivery channels" }),
    ).toBeVisible();

    // The bundled delivery strategies (Slack, Discord, SMTP, ...) are
    // registered in this install, so each is a compact row with its
    // description, a status and a link to its own setup page (no inline form).
    await expect(
      page.getByText("Get notifications in Slack"),
    ).toBeVisible();
    await expect(
      page.getByText("Get notifications in Discord"),
    ).toBeVisible();
    const discordRow = page.getByRole("listitem").filter({
      hasText: "Get notifications in Discord",
    });
    await expect(discordRow.getByText("Disabled")).toBeVisible();

    // Opening the row leads to the channel's setup page: Test and Status
    // sections, and the enable switch starts off.
    await discordRow.getByRole("link", { name: /^(Set up|Edit) Discord$/ }).click();
    await expect(page).toHaveURL(
      /\/settings\/notification-routing\/channel\/notification-discord\.discord$/,
    );
    await expect(
      page.getByRole("heading", { name: "Discord", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("switch", { name: /Enable this channel/ }),
    ).not.toBeChecked();
    await expect(
      page.getByRole("button", { name: "Run test" }),
    ).toBeVisible();
    await page.goBack();
    await expect(
      page.getByRole("heading", { name: "Notification routing", level: 1 }),
    ).toBeVisible({ timeout: 15_000 });

    // The retention policy section.
    await page.getByRole("tab", { name: "Retention" }).click();
    await expect(
      page.getByRole("heading", { name: "Retention" }),
    ).toBeVisible();

    // The delivery-attempts inspector is a section too; empty on a fresh DB.
    await page.getByRole("tab", { name: "Delivery attempts" }).click();
    await expect(page.getByText("No delivery attempts yet")).toBeVisible();
  });

  test("the navbar notification bell is present and links to the inbox", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "load" });

    // App shell mounted.
    await expect(
      page.getByRole("banner"),
    ).toBeVisible({ timeout: 15_000 });

    // The bell renders in the navbar-right slot as an icon-only Popover
    // trigger. With an empty inbox it carries no unread badge, so locate it by
    // its lucide Bell icon and open the popover to assert its contents.
    const bell = page.locator("button:has(svg.lucide-bell)").first();
    await expect(bell).toBeVisible();

    // Opening the bell shows the "Notifications" popover header and, with an
    // empty inbox, the no-unread empty state.
    await bell.click();
    await expect(
      page.getByText("Notifications", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("No unread notifications"),
    ).toBeVisible();

    // The footer link routes to the full inbox.
    const viewAll = page.getByRole("link", {
      name: "View all notifications",
    });
    await expect(viewAll).toBeVisible();
    await expect(viewAll).toHaveAttribute("href", "/notifications");
  });
});
