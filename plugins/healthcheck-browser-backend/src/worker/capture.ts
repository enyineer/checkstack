import type { Page } from "playwright-core";
import type { ScreenshotOmission } from "../protocol";
import { isTimeoutError, messageOf } from "./constants";
import { withTimeout } from "./timeout";
import { toPlaywrightLocator, candidatesOf, type TargetSpec } from "./locators";

/**
 * Screenshots: JPEG, CSS-pixel scale (so an element box maps straight onto the
 * image), size-capped by lowering the quality, with every element that holds a
 * secret painted over BEFORE the picture is taken.
 */

export interface Shot {
  buffer: Buffer;
  width: number;
  height: number;
  maskedElements: number;
}

const QUALITIES = [60, 40, 25, 15] as const;
const MASK_ATTRIBUTE = "data-cs-secret";

/** Pixel size of a JPEG (the first start-of-frame marker), or undefined. */
export function jpegSize({
  buffer,
}: {
  buffer: Buffer;
}): { width: number; height: number } | undefined {
  if (buffer.length < 4 || buffer[0] !== 0xFF || buffer[1] !== 0xD8) return undefined;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xFF) return undefined;
    const marker = buffer[offset + 1]!;
    if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
      offset += 2;
      continue;
    }
    const length = buffer.readUInt16BE(offset + 2);
    const isFrame =
      marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC;
    if (isFrame) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + length;
  }
  return undefined;
}

/**
 * Tag every element of the page whose value or text contains a secret, so the
 * screenshot can paint them over. Returns how many were tagged.
 */
async function tagSecretElements({
  page,
  values,
}: {
  page: Page;
  values: readonly string[];
}): Promise<number> {
  const secrets = values.filter((value) => value.length >= 3);
  if (secrets.length === 0) return 0;
  return withTimeout({
    ms: 2500,
    fallback: 0,
    run: () =>
      page.evaluate(
      ({ secrets: needles, attribute }) => {
        let count = 0;
        const contains = (text: string | null | undefined) =>
          typeof text === "string" && needles.some((needle) => text.includes(needle));
        for (const element of document.querySelectorAll("*")) {
          const value =
            element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
              ? element.value
              : undefined;
          let ownText = "";
          for (const child of element.childNodes) {
            if (child.nodeType === Node.TEXT_NODE) ownText += child.textContent ?? "";
          }
          if (contains(value) || contains(ownText)) {
            element.setAttribute(attribute, "1");
            count += 1;
          }
        }
        return count;
      },
      { secrets, attribute: MASK_ATTRIBUTE },
      ),
  });
}

async function untagSecretElements({ page }: { page: Page }): Promise<void> {
  await withTimeout({
    ms: 1500,
    fallback: undefined,
    run: () =>
      page.evaluate((attribute) => {
        for (const element of document.querySelectorAll(`[${attribute}]`)) {
          element.removeAttribute(attribute);
        }
      }, MASK_ATTRIBUTE),
  });
}

/** The outcome of one screenshot attempt: the picture, or why there is none. */
export type ShotOutcome = { shot: Shot } | { omitted: ScreenshotOmission };

/** How long to wait for the page to reach `domcontentloaded` before a shot. */
const SETTLE_MS = 3000;
/** Pause before the single retry of a failed shot, so a navigation can land. */
const RETRY_PAUSE_MS = 300;

/** "180 KB": the limit as the viewer states it. */
export function formatLimit({ bytes }: { bytes: number }): string {
  return `${Math.round(bytes / 1000)} KB`;
}

/**
 * Wait (bounded) for the page to settle: a click or submit that navigates
 * leaves the page without an execution context for a moment, and a screenshot
 * taken then fails with "Execution context was destroyed".
 */
async function settle({ page }: { page: Page }): Promise<void> {
  await withTimeout({
    ms: SETTLE_MS + 500,
    fallback: undefined,
    run: () => page.waitForLoadState("domcontentloaded", { timeout: SETTLE_MS }),
  });
}

/** The viewer sentence for a screenshot that threw. */
export function describeCaptureFailure({ error }: { error: unknown }): string {
  const text = messageOf(error);
  if (/execution context|navigat|frame was detached|target (page|closed)/i.test(text)) {
    return "the page was navigating";
  }
  if (isTimeoutError(error) || /timeout/i.test(text)) return "taking it timed out";
  const firstLine = (text.split("\n")[0] ?? "").trim().slice(0, 120);
  return firstLine.length > 0 ? `the browser could not take it (${firstLine})` : "the browser could not take it";
}

type FrameKind = "element" | "full-page" | "viewport";

type FrameResult =
  | { kind: "shot"; buffer: Buffer }
  | { kind: "too-large" }
  | { kind: "failed"; error: unknown };

type ShootAttempt = { buffer: Buffer } | { error: unknown };

/** One screenshot call, its failure returned (not thrown) so the caller records it. */
async function attemptShot({
  page,
  frame,
  element,
  options,
}: {
  page: Page;
  frame: FrameKind;
  element?: ReturnType<typeof toPlaywrightLocator> | undefined;
  options: Parameters<Page["screenshot"]>[0] & { type: "jpeg" };
}): Promise<ShootAttempt> {
  try {
    const buffer =
      frame === "element" && element
        ? await element.screenshot(options)
        : await page.screenshot({ ...options, fullPage: frame === "full-page" });
    return { buffer };
  } catch (error) {
    return { error };
  }
}

/**
 * One frame (element, full page or viewport) at falling JPEG qualities until
 * it fits. A failed shot is retried ONCE after the page settles: the usual
 * cause is a navigation the previous step started.
 */
async function shootFrame({
  page,
  frame,
  element,
  masks,
  maxBytes,
}: {
  page: Page;
  frame: FrameKind;
  element?: ReturnType<typeof toPlaywrightLocator> | undefined;
  masks: ReturnType<Page["locator"]>[];
  maxBytes: number;
}): Promise<FrameResult> {
  for (const quality of QUALITIES) {
    const options = {
      type: "jpeg" as const,
      quality,
      scale: "css" as const,
      animations: "disabled" as const,
      caret: "hide" as const,
      mask: masks,
      maskColor: "#1f2937",
      timeout: 5000,
    };
    let attempt = await attemptShot({ page, frame, element, options });
    if ("error" in attempt && !page.isClosed()) {
      await settle({ page });
      await Bun.sleep(RETRY_PAUSE_MS);
      attempt = await attemptShot({ page, frame, element, options });
    }
    if ("error" in attempt) return { kind: "failed", error: attempt.error };
    if (attempt.buffer.length <= maxBytes) return { kind: "shot", buffer: attempt.buffer };
  }
  return { kind: "too-large" };
}

/**
 * Take a screenshot with secret-filled elements masked. `maskTargets` are the
 * targets of every step that typed a secret (they stay masked even when the
 * value was cleared or re-rendered); elements that currently hold a secret
 * value are masked too.
 *
 * Never returns nothing: a shot that cannot be kept comes back as an
 * `omitted` outcome with the reason. A frame that is too large, or fails twice,
 * falls back from element or full page to the plain viewport before giving up.
 */
export async function takeScreenshot({
  page,
  maskTargets,
  secretValues,
  maxBytes,
  fullPage,
  element,
}: {
  page: Page;
  maskTargets: readonly TargetSpec[];
  secretValues: readonly string[];
  maxBytes: number;
  fullPage?: boolean;
  element?: ReturnType<typeof toPlaywrightLocator>;
}): Promise<ShotOutcome> {
  if (page.isClosed()) {
    return { omitted: { reason: "page-closed", message: "the page was closed before it could be taken" } };
  }
  await settle({ page });
  const tagged = await tagSecretElements({ page, values: secretValues });
  try {
    const masks = [
      page.locator(`[${MASK_ATTRIBUTE}]`),
      ...maskTargets.flatMap((target) =>
        candidatesOf({ target }).map((spec) => toPlaywrightLocator({ page, spec })),
      ),
    ];
    const frames: FrameKind[] = element
      ? ["element", "viewport"]
      : fullPage === true
        ? ["full-page", "viewport"]
        : ["viewport"];
    let last: FrameResult = { kind: "too-large" };
    for (const frame of frames) {
      const result = await shootFrame({ page, frame, element, masks, maxBytes });
      if (result.kind === "shot") {
        const size = jpegSize({ buffer: result.buffer }) ?? page.viewportSize() ?? { width: 1, height: 1 };
        return {
          shot: { buffer: result.buffer, width: size.width, height: size.height, maskedElements: tagged },
        };
      }
      last = result;
    }
    if (page.isClosed()) {
      return { omitted: { reason: "page-closed", message: "the page was closed before it could be taken" } };
    }
    // The last frame tried is the viewport: its outcome is the one to report.
    if (last.kind === "failed") {
      return {
        omitted: { reason: "capture-failed", message: describeCaptureFailure({ error: last.error }) },
      };
    }
    return {
      omitted: { reason: "too-large", message: `larger than the ${formatLimit({ bytes: maxBytes })} limit` },
    };
  } finally {
    if (tagged > 0) await untagSecretElements({ page });
  }
}
