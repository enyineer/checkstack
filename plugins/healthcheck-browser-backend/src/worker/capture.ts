import type { Page } from "playwright-core";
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

const QUALITIES = [60, 40, 25] as const;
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

/**
 * Take a screenshot with secret-filled elements masked. `maskTargets` are the
 * targets of every step that typed a secret (they stay masked even when the
 * value was cleared or re-rendered); elements that currently hold a secret
 * value are masked too.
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
}): Promise<Shot | undefined> {
  const tagged = await tagSecretElements({ page, values: secretValues });
  try {
    const masks = [
      page.locator(`[${MASK_ATTRIBUTE}]`),
      ...maskTargets.flatMap((target) =>
        candidatesOf({ target }).map((spec) => toPlaywrightLocator({ page, spec })),
      ),
    ];
    for (const quality of QUALITIES) {
      let buffer: Buffer;
      try {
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
        buffer = element
          ? await element.screenshot(options)
          : await page.screenshot({ ...options, fullPage: fullPage === true });
      } catch {
        return undefined;
      }
      if (buffer.length <= maxBytes) {
        const size = jpegSize({ buffer }) ?? page.viewportSize() ?? { width: 1, height: 1 };
        return { buffer, width: size.width, height: size.height, maskedElements: tagged };
      }
    }
    return undefined;
  } finally {
    if (tagged > 0) await untagSecretElements({ page });
  }
}
