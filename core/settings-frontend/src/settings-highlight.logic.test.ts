import { describe, expect, it } from "bun:test";
import { highlightForAWhile } from "./settings-highlight.logic";

const fakeElement = (): { dataset: DOMStringMap } => ({ dataset: {} });

describe("highlightForAWhile", () => {
  it("outlines the target and stops by itself", async () => {
    const element = fakeElement();
    highlightForAWhile({ element, durationMs: 5 });
    expect(element.dataset.settingsHighlight).toBe("true");
    await Bun.sleep(30);
    expect(element.dataset.settingsHighlight).toBeUndefined();
  });

  it("leaves no outline behind when the next target comes before the time is up", () => {
    const element = fakeElement();
    const end = highlightForAWhile({ element, durationMs: 60_000 });
    end();
    expect(element.dataset.settingsHighlight).toBeUndefined();
  });
});
