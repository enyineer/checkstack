import { describe, expect, it } from "bun:test";
import { CAPTURE_IMAGES_MAX_BYTES, CAPTURE_IMAGES_MAX_COUNT } from "@checkstack/healthcheck-common";
import {
  SCREENSHOT_MAX_BYTES_EACH,
  SCREENSHOT_MAX_BYTES_TOTAL,
  SCREENSHOT_MAX_COUNT,
} from "./screenshot-limits";

describe("screenshot budgets", () => {
  it("fit under the run store's cap, so the store never drops what the worker kept", () => {
    expect(SCREENSHOT_MAX_BYTES_TOTAL).toBeLessThanOrEqual(CAPTURE_IMAGES_MAX_BYTES);
    expect(SCREENSHOT_MAX_COUNT).toBeLessThanOrEqual(CAPTURE_IMAGES_MAX_COUNT);
    expect(SCREENSHOT_MAX_BYTES_EACH).toBeLessThanOrEqual(SCREENSHOT_MAX_BYTES_TOTAL);
  });

  it("hold a typical 10-step desktop flow at the per-shot limit", () => {
    expect(SCREENSHOT_MAX_BYTES_EACH * 10).toBeLessThanOrEqual(SCREENSHOT_MAX_BYTES_TOTAL);
  });
});
