import type { Page } from "@playwright/test";
import { extractErrorMessage } from "@checkstack/common";
import { AREAS, areaOf } from "./qa-areas.ts";
import type { QaRunner, Variant } from "./qa-shoot.ts";

/**
 * Interaction crawler: opens every dialog, sheet, popover, row menu and
 * confirmation a page offers, so dialogs are found by walking the UI instead of
 * from a hand-kept list. For each route it
 *   1. discovers the buttons in <main> whose name says "this opens something"
 *      (New, Edit, Delete, More actions, Rotate, Test, ...),
 *   2. clicks each one and shoots the overlay that appears,
 *   3. for a menu also opens each of its dialog-opening items,
 *   4. for a create-like dialog submits it EMPTY and shoots the validation errors,
 *   5. presses Escape (never confirms a destructive action).
 * Run it last or in its own process: a confirm that fires immediately would
 * change the data later shots look at.
 */

const OPENERS =
  /^(new|add|create|invite|generate|rotate|configure|set up|setup|import|export|edit|rename|delete|remove|revoke|more actions|actions|manage|details|preview|filter|columns|share|options|test|connect|disconnect|resolve|close|unlink|reset|archive|schedule|report|follow|page|pin|open|view|show|install|upload|assign|move|override|bulk|select|settings|help|timeframe|time range|environment|scope|sort|group by|density|customi[sz]e|save as|publish|unpublish|clone|copy link|api|token)\b/i;
const NEVER = /^(sign out|log out|save|submit|confirm|yes|apply|run now|trigger|send|delete all|dismiss all|mark all)/i;
const SUBMITS = /^(create|add|save|invite|generate|send|submit|install|connect|schedule|report|publish|import|upload|set up|setup|rotate|test)/i;

const OVERLAY =
  "[role=dialog]:visible, [role=alertdialog]:visible, [role=menu]:visible, [data-radix-popper-content-wrapper]:visible, [role=listbox]:visible";

function slug(value: string): string {
  return value.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "").slice(0, 36);
}

interface Trigger {
  label: string;
  index: number;
}

async function discover({ page, cap }: { page: Page; cap: number }): Promise<Trigger[]> {
  // One round trip: label and enabled state of every visible button in <main>.
  const all = await page
    .evaluate(() => {
      const out: { label: string; index: number; disabled: boolean }[] = [];
      let index = 0;
      for (const el of document.querySelectorAll("main button, main [role=button]")) {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (r.width === 0 || r.height === 0 || cs.visibility === "hidden" || cs.display === "none") continue;
        const label = (el.getAttribute("aria-label") ?? el.textContent ?? "").replaceAll(/\s+/g, " ").trim();
        out.push({ label, index, disabled: (el as HTMLButtonElement).disabled === true });
        index++;
      }
      return out.slice(0, 400);
    })
    .catch(() => []);
  const seen = new Set<string>();
  const out: Trigger[] = [];
  for (const b of all) {
    if (out.length >= cap) break;
    if (!b.label || b.label.length > 60 || NEVER.test(b.label) || !OPENERS.test(b.label) || b.disabled) continue;
    // One trigger per kind of button ("Delete Payments" and "Delete Checkout" are one).
    const key = b.label.split(" ")[0]!.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label: b.label, index: b.index });
  }
  return out;
}

async function overlayOpen({ page }: { page: Page }): Promise<boolean> {
  return await page.locator(OVERLAY).first().isVisible().catch(() => false);
}

async function closeOverlays({ page }: { page: Page }): Promise<void> {
  for (let i = 0; i < 3; i++) {
    if (!(await overlayOpen({ page }))) return;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
  }
}

async function openTrigger({ page, route, trigger }: { page: Page; route: string; trigger: Trigger }): Promise<boolean> {
  await closeOverlays({ page });
  if (!page.url().includes(route.split("?")[0]!)) await load({ page, route });
  await page.locator("main button:visible, main [role=button]:visible").nth(trigger.index).click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(600);
  return await overlayOpen({ page });
}

async function load({ page, route }: { page: Page; route: string }): Promise<void> {
  await page.goto(route, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(500);
}

export async function crawl({
  runner,
  routes,
  variant,
  cap,
}: {
  runner: QaRunner;
  routes: readonly { name: string; route: string }[];
  variant: Variant;
  cap: number;
}): Promise<{ opened: number; routes: number }> {
  const page = await runner.page({ who: "admin", variant });
  let opened = 0;
  for (const { name, route } of routes) {
    const area = AREAS[areaOf({ route, name })];
    let triggers: Trigger[] = [];
    try {
      await load({ page, route });
      triggers = await discover({ page, cap });
    } catch (error) {
      console.warn(`  crawl: cannot open ${route}: ${extractErrorMessage(error).slice(0, 120)}`);
      continue;
    }
    for (const trigger of triggers) {
      const base = `crawl-${slug(name)}-${slug(trigger.label)}`;
      const open = (): Promise<boolean> => openTrigger({ page, route, trigger });
      if (!(await open())) {
        await load({ page, route });
        continue;
      }
      opened++;
      await runner.capture({
        entry: { area, name: base, route, state: `${route}: "${trigger.label}" opened`, kind: "dialog", fast: true },
        variant,
        action: async () => {},
      });
      const isMenu = await page.locator("[role=menu]:visible").first().isVisible().catch(() => false);
      if (isMenu) {
        const items = page.locator("[role=menu]:visible [role=menuitem]:visible");
        const n = Math.min(await items.count(), 12);
        const labels: string[] = [];
        for (let i = 0; i < n; i++) labels.push(((await items.nth(i).textContent().catch(() => "")) ?? "").replaceAll(/\s+/g, " ").trim());
        for (const [i, label] of labels.entries()) {
          if (!label || NEVER.test(label) || /^(duplicate|pause|resume|enable|disable|copy|run)/i.test(label)) continue;
          if (!(await open())) break;
          await items.nth(i).click({ timeout: 3000 }).catch(() => {});
          await page.waitForTimeout(700);
          if (page.url().includes(route.split("?")[0]!) && (await overlayOpen({ page })) && !(await page.locator("[role=menu]:visible").first().isVisible().catch(() => false))) {
            opened++;
            await runner.capture({
              entry: { area, name: `${base}-${slug(label)}`, route, state: `${route}: "${trigger.label}" > "${label}"`, kind: "dialog", fast: true },
              variant,
              action: async () => {},
            });
          }
          await closeOverlays({ page });
          if (!page.url().includes(route.split("?")[0]!)) await load({ page, route });
        }
        continue;
      }
      // A create-like dialog: submit it empty and shoot the validation errors.
      const dialog = page.locator("[role=dialog]:visible, [role=alertdialog]:visible").first();
      if (await dialog.isVisible().catch(() => false)) {
        const primary = dialog.getByRole("button", { name: SUBMITS }).last();
        if ((await primary.count().catch(() => 0)) > 0 && (await primary.isEnabled().catch(() => false)) && /^(new|add|create|invite|generate|set up|setup|import|schedule|report)/i.test(trigger.label)) {
          await primary.click({ timeout: 3000 }).catch(() => {});
          await page.waitForTimeout(800);
          if (await dialog.isVisible().catch(() => false)) {
            await runner.capture({
              entry: { area, name: `${base}-validation`, route, state: `${route}: "${trigger.label}" submitted empty (validation)`, kind: "dialog", fast: true },
              variant,
              action: async () => {},
            });
          }
        }
      }
      await closeOverlays({ page });
    }
  }
  return { opened, routes: routes.length };
}
