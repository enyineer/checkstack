import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";

/**
 * Pre-release visual QA of the shared UI kit: every Storybook story, light and
 * dark, plus one contact sheet per component. Output layout:
 *   <out>/storybook/<component>/<story-id>--{light,dark}.png
 *   <out>/storybook/<component>/_contact-sheet-{light,dark}.png
 *   <out>/storybook/storybook-index.json, storybook-issues.json
 */

export type Theme = "light" | "dark";
const THEMES: readonly Theme[] = ["light", "dark"];

const VIEWPORT = { width: 1100, height: 800 } as const;
const OVERLAY_VIEWPORT = { width: 1000, height: 700 } as const;
const WORKERS = 4;
/** ImageMagick needs an explicit font file for tile labels (macOS system font). */
const LABEL_FONT = process.env.SHOTS_SB_FONT ?? "/System/Library/Fonts/Supplemental/Arial.ttf";

const StoryIndexSchema = z.object({
  entries: z.record(
    z.string(),
    z.object({
      id: z.string(),
      title: z.string(),
      name: z.string(),
      type: z.string(),
      importPath: z.string().optional(),
    }),
  ),
});

export interface StoryRef {
  storyId: string;
  title: string;
  name: string;
  component: string;
  file: string;
}

export interface StoryRecord extends StoryRef {
  fileLight: string | undefined;
  fileDark: string | undefined;
  consoleErrors: string[];
  pageErrors: string[];
  overflowX: boolean;
  emptyRender: boolean;
  clippedText: string[];
  overlay: boolean;
  /** An overlay story whose trigger could not be opened (the shot shows it closed). */
  overlayNotOpened: boolean;
  failures: string[];
}

const slugify = ({ value }: { value: string }): string =>
  value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .replace(/-$/, "");

/** Component slug = last title segment; collisions get their parent path prepended. */
export function assignComponents({
  entries,
}: {
  entries: readonly { id: string; title: string; name: string; importPath?: string }[];
}): StoryRef[] {
  const titles = [...new Set(entries.map((entry) => entry.title))];
  const byLast = new Map<string, string[]>();
  for (const title of titles) {
    const last = slugify({ value: title.split("/").at(-1) ?? title });
    byLast.set(last, [...(byLast.get(last) ?? []), title]);
  }
  const slugFor = new Map<string, string>();
  for (const [last, group] of byLast) {
    for (const title of group) {
      if (group.length === 1) {
        slugFor.set(title, last);
      } else {
        slugFor.set(title, slugify({ value: title.split("/").slice(-2).join("-") }));
      }
    }
  }
  return entries.map((entry) => ({
    storyId: entry.id,
    title: entry.title,
    name: entry.name,
    component: slugFor.get(entry.title) ?? slugify({ value: entry.title }),
    file: entry.importPath ?? "",
  }));
}

interface Probe {
  overflowX: boolean;
  emptyRender: boolean;
  clippedText: string[];
  overlay: boolean;
  rootHeight: number;
  rootWidth: number;
}

async function probe({ page, titleIsOverlay }: { page: Page; titleIsOverlay: boolean }): Promise<Probe> {
  return page.evaluate((forceOverlay: boolean): Probe => {
    const root = document.querySelector<HTMLElement>("#storybook-root");
    const rect = root?.getBoundingClientRect();
    const overlay =
      forceOverlay ||
      document.querySelector(
        "[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [role=tooltip], [data-radix-popper-content-wrapper], [data-state=open][data-side]",
      ) !== null;
    const scope: ParentNode = overlay ? document.body : (root ?? document.body);
    // Serialized into the page by evaluate(): must stay self-contained.
    // eslint-disable-next-line unicorn/consistent-function-scoping
    const visible = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    };
    const hasContent =
      // innerText (not textContent): hidden text and <script> bodies must not count as content.
      // eslint-disable-next-line unicorn/prefer-dom-node-text-content
      document.body.innerText.trim().length > 0 ||
      [...scope.querySelectorAll("svg, img, canvas, input, textarea, select, button, video, [role]")].some((el) => visible(el)) ||
      // Painted boxes (skeleton bars, progress tracks) count as content even without
      // text; the decorator's own background wrapper (root's first child) does not.
      [...(root?.firstElementChild?.querySelectorAll("*") ?? [])].some(
        (el) => visible(el) && getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)",
      );

    const clipped: string[] = [];
    for (const el of scope.querySelectorAll<HTMLElement>("*")) {
      if (clipped.length >= 5) break;
      const s = getComputedStyle(el);
      const clips = s.overflowX === "hidden" || s.overflowX === "clip";
      if (!clips || s.textOverflow === "ellipsis") continue;
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 1 && visible(el)) {
        const text = (el.textContent ?? "").trim().replaceAll(/\s+/g, " ").slice(0, 60);
        clipped.push(`<${el.tagName.toLowerCase()}> ${text} (scrollW ${el.scrollWidth} > clientW ${el.clientWidth})`);
      }
    }
    return {
      overflowX: root ? root.scrollWidth > root.clientWidth + 1 : false,
      emptyRender: !hasContent,
      clippedText: clipped,
      overlay,
      rootHeight: rect?.height ?? 0,
      rootWidth: rect?.width ?? 0,
    };
  }, titleIsOverlay);
}

const OVERLAY_SELECTOR =
  "[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [role=tooltip], [data-radix-popper-content-wrapper], [data-state=open][data-side]";

/**
 * Overlay stories render a closed trigger; open it so the screenshot shows the
 * overlay itself. Click first (dialogs, sheets, popovers, menus), then
 * hover + focus (tooltips). Toast stories fire every trigger button.
 * Returns whether an overlay/toast is on screen afterwards.
 */
async function openOverlay({ page, title }: { page: Page; title: string }): Promise<boolean> {
  const root = page.locator("#storybook-root");
  if (await page.locator(OVERLAY_SELECTOR).first().isVisible().catch(() => false)) return true;
  if (/toast/i.test(title)) {
    const buttons = root.locator("button:visible");
    const count = Math.min(await buttons.count(), 6);
    for (let index = 0; index < count; index++) {
      await buttons.nth(index).click({ timeout: 2000 }).catch(() => {});
    }
    await page.waitForTimeout(500);
    return count > 0;
  }
  const trigger = root
    .locator("[aria-haspopup], [aria-expanded=false], [data-state=closed], button:visible, [tabindex='0']")
    .first();
  if ((await trigger.count()) === 0) return false;
  // A click dismisses a Radix tooltip, so tooltips only get hover + focus.
  if (!/tooltip/i.test(title)) {
    await trigger.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
  if (await page.locator(OVERLAY_SELECTOR).first().isVisible().catch(() => false)) return true;
  await trigger.hover({ timeout: 2000 }).catch(() => {});
  await trigger.focus({ timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(900);
  return page.locator(OVERLAY_SELECTOR).first().isVisible().catch(() => false);
}

export async function waitRendered({ page }: { page: Page }): Promise<void> {
  await page
    .waitForSelector("body.sb-show-main, body.sb-show-errordisplay", { timeout: 20_000 })
    .catch(() => {});
  await page.evaluate(() => document.fonts.ready).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(250);
}

async function shootStory({
  context,
  baseUrl,
  story,
  outDir,
}: {
  context: BrowserContext;
  baseUrl: string;
  story: StoryRef;
  outDir: string;
}): Promise<StoryRecord> {
  const record: StoryRecord = {
    ...story,
    fileLight: undefined,
    fileDark: undefined,
    consoleErrors: [],
    pageErrors: [],
    overflowX: false,
    emptyRender: false,
    clippedText: [],
    overlay: false,
    overlayNotOpened: false,
    failures: [],
  };
  const titleIsOverlay = /overlay/i.test(story.title);
  for (const theme of THEMES) {
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300));
    });
    page.on("pageerror", (error) => pageErrors.push(error.message.slice(0, 300)));
    try {
      const url = `${baseUrl}/iframe.html?id=${encodeURIComponent(story.storyId)}&viewMode=story&globals=theme:${theme}`;
      await page.goto(url, { waitUntil: "load", timeout: 30_000 });
      await waitRendered({ page });
      const isDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
      if (theme === "dark" && !isDark) {
        await page.evaluate(() => {
          document.documentElement.classList.remove("light");
          document.documentElement.classList.add("dark");
        });
        await page.waitForTimeout(150);
      }
      if (theme === "light" && isDark) {
        await page.evaluate(() => document.documentElement.classList.remove("dark"));
      }
      let opened = false;
      if (/overlay|toast|usermenu/i.test(story.title)) {
        await page.setViewportSize(OVERLAY_VIEWPORT);
        opened = await openOverlay({ page, title: story.title });
      }
      const info = await probe({ page, titleIsOverlay: titleIsOverlay || opened });
      const file = `${story.storyId}--${theme}.png`;
      const target = path.join(outDir, file);
      if (info.overlay || info.rootHeight < 2 || info.rootWidth < 2) {
        await page.setViewportSize(OVERLAY_VIEWPORT);
        await page.waitForTimeout(150);
        await page.screenshot({ path: target });
      } else {
        await page.locator("#storybook-root").screenshot({ path: target, animations: "disabled" });
      }
      if (theme === "light") {
        record.fileLight = file;
        record.overflowX = info.overflowX;
        record.emptyRender = info.emptyRender;
        record.clippedText = info.clippedText;
        record.overlay = info.overlay;
        record.overlayNotOpened = /overlay|toast|usermenu/i.test(story.title) && !opened;
      } else {
        record.fileDark = file;
        record.overflowX ||= info.overflowX;
        record.emptyRender ||= info.emptyRender;
        for (const clip of info.clippedText) {
          if (!record.clippedText.includes(clip) && record.clippedText.length < 5) record.clippedText.push(clip);
        }
      }
    } catch (error) {
      record.failures.push(`${theme}: ${extractErrorMessage(error)}`);
    } finally {
      for (const message of consoleErrors) {
        if (!record.consoleErrors.includes(message)) record.consoleErrors.push(message);
      }
      for (const message of pageErrors) {
        if (!record.pageErrors.includes(message)) record.pageErrors.push(message);
      }
      await page.close().catch(() => {});
    }
  }
  return record;
}

function run({ command, args }: { command: string; args: string[] }): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "ignore" });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`))));
  });
}

async function contactSheet({
  records,
  dir,
  theme,
}: {
  records: readonly StoryRecord[];
  dir: string;
  theme: Theme;
}): Promise<void> {
  const tiles = records.flatMap((record) => {
    const file = theme === "light" ? record.fileLight : record.fileDark;
    return file ? [{ file: path.join(dir, file), label: record.name }] : [];
  });
  if (tiles.length === 0) return;
  const args = [
    "-background", theme === "dark" ? "#111111" : "#f4f4f4",
    "-fill", theme === "dark" ? "white" : "black",
    "-font", LABEL_FONT,
    "-pointsize", "14",
    "-geometry", "480x360>+8+8",
    "-tile", "3x",
  ];
  for (const tile of tiles) args.push("-label", tile.label, tile.file);
  args.push(path.join(dir, `_contact-sheet-${theme}.png`));
  await run({ command: "montage", args });
}

async function worker({
  browser,
  baseUrl,
  queue,
  root,
  onDone,
}: {
  browser: Browser;
  baseUrl: string;
  queue: StoryRef[];
  root: string;
  onDone: (record: StoryRecord) => void;
}): Promise<void> {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  for (let story = queue.shift(); story; story = queue.shift()) {
    const outDir = path.join(root, story.component);
    await mkdir(outDir, { recursive: true });
    try {
      onDone(await shootStory({ context, baseUrl, story, outDir }));
    } catch (error) {
      onDone({
        ...story,
        fileLight: undefined,
        fileDark: undefined,
        consoleErrors: [],
        pageErrors: [],
        overflowX: false,
        emptyRender: false,
        clippedText: [],
        overlay: false,
        overlayNotOpened: false,
        failures: [extractErrorMessage(error)],
      });
    }
  }
  await context.close();
}

/** `baseUrl` is the URL a static server serves `storybook-static` on. */
export async function captureStorybook({
  baseUrl,
  outRoot,
  only,
}: {
  baseUrl: string;
  outRoot: string;
  only?: RegExp;
}): Promise<{ stories: number; failed: number; issues: number }> {
  const root = path.join(outRoot, "storybook");
  await mkdir(root, { recursive: true });
  const indexResponse = await fetch(`${baseUrl}/index.json`);
  const parsed = StoryIndexSchema.parse(await indexResponse.json());
  const entries = Object.values(parsed.entries).filter((entry) => entry.type === "story");
  const all = assignComponents({ entries });
  const stories = only ? all.filter((story) => only.test(story.storyId)) : all;
  console.log(`[storybook] ${all.length} stories in index, shooting ${stories.length}`);

  const browser = await chromium.launch();
  const queue = [...stories];
  const records: StoryRecord[] = [];
  const started = Date.now();
  try {
    await Promise.all(
      Array.from({ length: WORKERS }, () =>
        worker({
          browser,
          baseUrl,
          queue,
          root,
          onDone: (record) => {
            records.push(record);
            if (records.length % 50 === 0) {
              console.log(`[storybook] ${records.length}/${stories.length} (${Math.round((Date.now() - started) / 1000)}s)`);
            }
          },
        }),
      ),
    );
  } finally {
    await browser.close();
  }

  records.sort((a, b) => a.storyId.localeCompare(b.storyId));
  const byComponent = new Map<string, StoryRecord[]>();
  for (const record of records) {
    byComponent.set(record.component, [...(byComponent.get(record.component) ?? []), record]);
  }
  for (const [component, group] of byComponent) {
    for (const theme of THEMES) {
      await contactSheet({ records: group, dir: path.join(root, component), theme }).catch((error) =>
        console.warn(`[storybook] contact sheet ${component}/${theme}: ${extractErrorMessage(error)}`),
      );
    }
  }

  const index = records.map((record) => ({
    storyId: record.storyId,
    title: record.title,
    name: record.name,
    component: record.component,
    file: record.fileLight ? `${record.component}/${record.fileLight}` : null,
    fileDark: record.fileDark ? `${record.component}/${record.fileDark}` : null,
    consoleErrors: record.consoleErrors,
    pageErrors: record.pageErrors,
    overflowX: record.overflowX,
    emptyRender: record.emptyRender,
    clippedText: record.clippedText,
    overlay: record.overlay,
    overlayNotOpened: record.overlayNotOpened,
    failures: record.failures,
  }));
  const issues = index.filter(
    (entry) =>
      entry.consoleErrors.length > 0 ||
      entry.pageErrors.length > 0 ||
      entry.overflowX ||
      entry.emptyRender ||
      entry.clippedText.length > 0 ||
      entry.failures.length > 0 ||
      entry.overlayNotOpened ||
      !entry.file ||
      !entry.fileDark,
  );
  await writeFile(path.join(root, "storybook-index.json"), JSON.stringify(index, undefined, 2));
  await writeFile(path.join(root, "storybook-issues.json"), JSON.stringify(issues, undefined, 2));
  const failed = records.filter((record) => record.failures.length > 0).length;
  console.log(`[storybook] done: ${records.length} stories, ${failed} failed, ${issues.length} with issues`);
  return { stories: records.length, failed, issues: issues.length };
}
