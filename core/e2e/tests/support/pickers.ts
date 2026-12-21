import { expect } from "@checkstack/test-utils-frontend/playwright";
import type { Locator, Page } from "@playwright/test";

/**
 * Pick a resource by name in a `ResourcePicker` (the caller-scoped, server
 * searched picker behind "Affected systems" and friends).
 *
 * The picker is a search field (`role="combobox"`) whose option list is a
 * portaled popover, so the options live OUTSIDE the dialog and are located on
 * the page. Searching by the namespaced name keeps the option unique on a
 * shared database. The pick shows as a chip in the "Selected <noun>s" list
 * next to the field; Tab then leaves the field, which closes the list so it
 * cannot cover the controls below it.
 */
export async function pickResource({
  page,
  scope,
  label,
  name,
  noun = "system",
}: {
  page: Page;
  /** The dialog or form that holds the picker. */
  scope: Locator;
  /** The picker's label, e.g. "Affected systems". */
  label: string | RegExp;
  /** The resource's display name (namespaced, so unique). */
  name: string;
  noun?: string;
}): Promise<void> {
  const field = scope.getByRole("combobox", { name: label });
  await field.fill(name);
  await page.getByRole("option", { name, exact: true }).click();
  await expect(
    scope.getByRole("list", { name: `Selected ${noun}s` }).getByText(name, {
      exact: true,
    }),
  ).toBeVisible();
  await field.press("Tab");
}

/**
 * Fill a `DateTimePicker` inside the field group labelled `label` (an
 * incident/maintenance editor's "Start" / "End"). The picker has no single
 * input: it is Month / Day / Year text inputs plus Hour / Minute, found by
 * their accessible names (the visual order follows the browser locale, so
 * never rely on position). In a 12-hour locale (en-US, the Playwright default)
 * the hour is the 1-12 clock face and a "Time of day" button switches AM/PM.
 */
export async function fillDateTime({
  page,
  label,
  date,
}: {
  page: Page | Locator;
  label: string;
  date: Date;
}): Promise<void> {
  // The group is named by its label plus the "(required)" marker.
  const group = page.getByRole("group", {
    name: new RegExp(String.raw`^${label}\b`),
  });
  const pad = (value: number): string => String(value).padStart(2, "0");
  await group.getByRole("textbox", { name: "Day", exact: true }).fill(pad(date.getDate()));
  await group
    .getByRole("textbox", { name: "Month", exact: true })
    .fill(pad(date.getMonth() + 1));
  await group
    .getByRole("textbox", { name: "Year", exact: true })
    .fill(String(date.getFullYear()));

  const period = group.getByRole("button", { name: /^Time of day, (AM|PM)/ });
  const twelveHour = (await period.count()) > 0;
  const hours = date.getHours();
  const clockHour = twelveHour ? hours % 12 || 12 : hours;
  await group
    .getByRole("textbox", { name: "Hour", exact: true })
    .fill(twelveHour ? String(clockHour) : pad(hours));
  await group
    .getByRole("textbox", { name: "Minute", exact: true })
    .fill(pad(date.getMinutes()));
  if (twelveHour) {
    const wanted = hours >= 12 ? "PM" : "AM";
    const current = (await period.getAttribute("aria-label")) ?? "";
    if (!current.includes(`, ${wanted}`)) await period.click();
    await expect(period).toHaveAttribute("aria-label", new RegExp(String.raw`, ${wanted}\.`));
  }
}
