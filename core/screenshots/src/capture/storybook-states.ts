import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { extractErrorMessage } from "@checkstack/common";
import { waitRendered, type Theme } from "./storybook-capture.ts";

/**
 * The states of shared components that a story only reaches after an action: an
 * open overlay, a finished test, a hovered row, keyboard focus. Output:
 *   <out>/storybook-states/<name>--{light,dark}.png and states-index.json
 */

type Act = (page: Page) => Promise<void>;

export interface StoryState {
  name: string;
  story: string;
  act: Act;
  size?: { width: number; height: number };
}

const by = (name: RegExp | string) => (page: Page) =>
  page
    .locator("button, [role=combobox], [role=radio], [role=tab], a, input, textarea, tr")
    .filter({ visible: true })
    .and(typeof name === "string" ? page.locator(name) : page.getByRole("button", { name }).or(page.getByRole("combobox", { name })).or(page.getByRole("radio", { name })).or(page.getByRole("row", { name })).or(page.getByRole("link", { name })))
    .first();

const click = (name: RegExp | string, wait = 500): Act => async (page) => {
  await by(name)(page).click({ timeout: 5000 });
  await page.waitForTimeout(wait);
};
const hover = (name: RegExp | string): Act => async (page) => {
  await by(name)(page).hover({ timeout: 5000 });
  await page.waitForTimeout(800);
};
const hoverAt = (css: string): Act => async (page) => {
  await page.locator(css).filter({ visible: true }).first().hover({ timeout: 5000 });
  await page.waitForTimeout(600);
};
/** The pointer in the middle of the largest drawing. */
const hoverChart: Act = async (page) => {
  const boxes = await page.locator("#storybook-root svg").evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })));
  const box = boxes.toSorted((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!box) throw new Error("no drawing to hover");
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.5, { steps: 4 });
  await page.waitForTimeout(500);
};
/** Real keyboard focus: `:focus-visible` needs a key press first. */
const focus = (name: RegExp | string): Act => async (page) => {
  await page.keyboard.press("Tab");
  await by(name)(page).focus({ timeout: 5000 });
  await page.waitForTimeout(400);
};
const type = (css: string, text: string): Act => async (page) => {
  await page.locator(css).filter({ visible: true }).first().click({ timeout: 5000 });
  await page.keyboard.type(text);
  await page.waitForTimeout(600);
};
const seq = (...acts: Act[]): Act => async (page) => {
  for (const act of acts) await act(page);
};

const s = (story: string, suffix: string, act: Act, size?: StoryState["size"]): StoryState => ({ story, name: `${story}--${suffix}`, act, ...(size ? { size } : {}) });

const PANEL = "components-editors-scripttestpanel--";
const SETUP = "components-layout-connectorsetup--";

export const STORY_STATES: readonly StoryState[] = [
  // stories named after a result that only show the idle state
  s(`${PANEL}failure`, "ran", click(/^Run$/, 1500)),
  s(`${PANEL}shell-success`, "ran", click(/^Run$/, 1500)),
  s(`${PANEL}type-script-success`, "ran", click(/^Run$/, 1500)),
  s(`${PANEL}shell-exit-code-is-a-result`, "ran", click(/^Run$/, 1500)),
  s(`${PANEL}shell-timed-out`, "ran", click(/^Run$/, 1500)),
  s(`${PANEL}collapsed-by-default`, "open", click(/^Test script/)),
  s(`${SETUP}test-running`, "ran", click(/^Run test$/, 500)),
  s(`${SETUP}test-success`, "ran", click(/^Run test$/, 2000)),
  s(`${SETUP}test-failure`, "ran", click(/^Run test$/, 2000)),
  // closed editors and pickers
  s("components-editors-steptestdrawer--as-drawer", "open", click(/Open test result/)),
  s("components-editors-steptypepicker--single-list", "open", click(/^Add step/)),
  s("components-editors-steptypepicker--tabbed", "open", click(/^Add step/)),
  s("components-editors-steptypepicker--narrowing-disclosure", "open", click(/^Narrow the list/)),
  s("components-inputs-select--default", "open", click("[role=combobox]")),
  s("components-inputs-select--grouped", "open", click("[role=combobox]")),
  s("components-inputs-colorpicker--default", "open", click(/^Pick color/)),
  s("components-inputs-datetimepicker--default", "open", click(/^Open calendar/)),
  s("components-inputs-daterangefilter--default", "custom", click(/^Custom/)),
  s("components-inputs-daterangefilter--default", "calendar", seq(click(/^Custom/), click(/^Open calendar/))),
  s("components-inputs-suggestinput--header-name", "open", type("input", "con")),
  s("components-inputs-resourcepicker--multiple", "open", click("[role=combobox]")),
  s("components-inputs-resourcepicker--single", "open", click("[role=combobox]")),
  s("components-inputs-resourcepicker--single", "no-match", type("[role=combobox]", "zzz")),
  s("components-inputs-fieldhelp--full", "open", click(/^Help/)),
  s("components-inputs-fieldhelp--summary-only", "hover", hover(/^Help/)),
  s("components-inputs-fieldhelp--within-a-form", "open", click(/^Help/)),
  s("components-automation-variablepicker--default", "open", click(/insert variable/)),
  s("components-automation-templatevalueinput--with-properties", "open", type("[role=combobox]", "{{")),
  s("components-data-datatable--filterable-columns", "filtered", click(/^degraded/)),
  s("components-data-datatable--no-results", "typed", type("input", "zzz")),
  s("components-data-datatable--with-facets", "open", click(/^Filter by status/)),
  s("components-data-datatable--with-selection", "selected", seq(click('[aria-label="Select api-gateway"]'), click('[aria-label="Select cache"]'))),
  s("components-data-rowactions--with-overflow-menu", "open", click(/^More actions/)),
  s("components-data-resultviewer-parts--pickable-value-popover", "open", click(/^Add rule/)),
  s("components-display-chip--popover-trigger-chip", "open", click(/systems/)),
  s("components-data-copyablevalue--basic", "copied", click(/^Copy/, 300)),
  // overlays
  s("components-overlays-confirmprovider--default", "open", click(/^Delete satellite/)),
  s("components-overlays-confirmationmodal--loading", "open", click(/^Open/)),
  s("components-overlays-confirmationmodal--info", "open", click(/^Open/)),
  s("components-overlays-confirmationmodal--warning", "open", click(/^Open/)),
  s("components-overlays-dialog--top-anchored", "open", click(/^Open/)),
  s("components-overlays-popover--default", "open", click(/^Open/)),
  s("components-overlays-sheet--default", "open", click(/^Open/)),
  s("components-overlays-sheet--from-the-bottom", "open", click(/^Open/)),
  s("components-overlays-sheet--large-size", "open", click(/^Open/)),
  s("components-overlays-modalscrim--default", "open", click(/^Show scrim/)),
  s("components-overlays-tooltip--default", "hover", hover(/^More information/)),
  s("components-overlays-tooltip--long-content", "hover", hover(/^More information/)),
  s("components-overlays-tooltip--custom-trigger", "focus", focus(/^Probe interval/)),
  s("components-navigation-usermenu--default", "open", click(/^Account menu/)),
  s("components-navigation-hoverflyout--rail-entry", "hover", hover("a")),
  s("foundations-toasttemplates--helpers", "shown", seq(click(/^Fire success/), click(/^Fire error/), click(/^Fire truncated/, 300))),
  s("components-feedback-toast--triggers", "shown", seq(click(/^Info/), click(/^Warning/, 300))),
  // layouts that need another size
  s("components-layout-editorpage--section-index", "wide", async () => {}, { width: 1600, height: 1000 }),
  s("components-layout-pagelayout--denied", "shown", async () => {}, { width: 1200, height: 800 }),
  // hover
  ...(["primary", "secondary", "ghost", "destructive", "link"] as const).flatMap((kind) => [
    s(`components-inputs-button--${kind}`, "hover", hover("button")),
    s(`components-inputs-button--${kind}`, "focus", focus("button")),
  ]),
  s("components-inputs-iconbutton--default", "hover", hover("button")),
  s("components-inputs-iconbutton--default", "focus", focus("button")),
  s("components-data-datatable--default", "row-hover", hoverAt("tbody tr:nth-child(2)")),
  s("components-display-rowbutton--rows", "hover", hover("button")),
  s("components-display-rowbutton--rows", "focus", focus("button")),
  s("components-layout-clickablecard--with-own-controls", "hover", hoverAt("#storybook-root > * > *")),
  s("components-inputs-optioncard--compact-with-tooltip-descriptions", "hover", hover(/^TCP/)),
  s("components-inputs-optioncard--compact-with-tooltip-descriptions", "focus", focus(/^TCP/)),
  s("components-display-chip--toggle-filters", "hover", hover(/^slow/)),
  s("components-data-rowactions--with-disabled-and-tooltip", "hover", hoverAt('[aria-label="Regenerate secret"]')),
  s("components-inputs-input--default", "focus", focus("input")),
  s("components-inputs-input--invalid", "focus", focus("input")),
  s("components-inputs-select--default", "focus", focus("[role=combobox]")),
  s("components-inputs-toggle--interactive", "focus", focus('[role=switch]')),
  s("components-inputs-checkbox--default", "focus", focus("input")),
  s("components-inputs-segmentedcontrol--in-section-header", "focus", focus('[role=radio]')),
  s("components-navigation-tabs--basic", "focus", focus('[role=tab]')),
  s("components-navigation-tabs--overflowing", "scrolled", click(/^Scroll tabs right/)),
  s("components-inputs-searchinput--default", "focus", focus("input")),
  // chart tooltips
  s("charts-multiserieschart--ten-series-palette", "tooltip", hoverChart),
  s("charts-timeserieschart--p-50-with-p-95", "tooltip", hoverChart),
  s("dashboards-chart-panels--time-series-twelve-series-palette", "tooltip", hoverChart),
  s("dashboards-chart-panels--time-series-stacked-areas", "tooltip", hoverChart),
  s("status-heartbeatstrip--all-up", "tooltip", hoverAt("#storybook-root svg, #storybook-root [data-bucket], #storybook-root span")),
];

export async function captureStorybookStates({ baseUrl, outRoot, only }: { baseUrl: string; outRoot: string; only?: RegExp }): Promise<{ failed: number }> {
  const root = path.join(outRoot, "storybook-states");
  await mkdir(root, { recursive: true });
  const states = only ? STORY_STATES.filter((state) => only.test(state.name)) : STORY_STATES;
  const browser = await chromium.launch();
  const index: { name: string; theme: Theme; file?: string; failure?: string }[] = [];
  try {
    for (const state of states) {
      for (const theme of ["light", "dark"] as const) {
        const context = await browser.newContext({ viewport: state.size ?? { width: 1000, height: 640 }, reducedMotion: "reduce" });
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        const page = await context.newPage();
        try {
          await page.goto(`${baseUrl}/iframe.html?id=${state.story}&viewMode=story&globals=theme:${theme}`, { waitUntil: "load", timeout: 30_000 });
          await waitRendered({ page });
          await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), theme === "dark");
          await state.act(page);
          const file = `${state.name}--${theme}.png`;
          await page.screenshot({ path: path.join(root, file) });
          index.push({ name: state.name, theme, file });
        } catch (error) {
          index.push({ name: state.name, theme, failure: extractErrorMessage(error).slice(0, 300) });
          console.log(`  FAILED ${state.name} ${theme}: ${extractErrorMessage(error).slice(0, 200)}`);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  if (!only) await writeFile(path.join(root, "states-index.json"), JSON.stringify(index, undefined, 2));
  const failed = index.filter((entry) => entry.failure).length;
  console.log(`[storybook] ${index.length - failed} state shots, ${failed} failed`);
  return { failed };
}
