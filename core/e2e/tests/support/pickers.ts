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
 * input: it is DD/MM/YYYY + HH/MM text inputs, found by their placeholders;
 * the minute input is the second "MM" (after the month).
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
  await group.getByPlaceholder("DD").fill(pad(date.getDate()));
  await group.getByPlaceholder("MM").first().fill(pad(date.getMonth() + 1));
  await group.getByPlaceholder("YYYY").fill(String(date.getFullYear()));
  await group.getByPlaceholder("HH").fill(pad(date.getHours()));
  await group.getByPlaceholder("MM").last().fill(pad(date.getMinutes()));
}
