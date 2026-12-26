/**
 * The browser worker's screenshot budgets. They are chosen to fit UNDER the
 * run store's cap (`CAPTURE_IMAGES_MAX_BYTES` / `CAPTURE_IMAGES_MAX_COUNT` in
 * `@checkstack/healthcheck-common`), so the store never has to drop a picture
 * the worker kept: `screenshot-limits.test.ts` asserts it.
 */

/** Largest single screenshot (JPEG, quality lowered until it fits). */
export const SCREENSHOT_MAX_BYTES_EACH = 180_000;

/** Largest total of one run's screenshots: ten full-size shots. */
export const SCREENSHOT_MAX_BYTES_TOTAL = 1_800_000;

/** Most screenshots one run emits. */
export { CAPTURE_IMAGES_MAX_COUNT as SCREENSHOT_MAX_COUNT } from "@checkstack/healthcheck-common";
