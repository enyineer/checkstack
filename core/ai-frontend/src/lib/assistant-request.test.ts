import { describe, expect, it } from "bun:test";
import {
  buildAssistantPrompt,
  clearAssistantRequest,
  getPendingAssistantRequest,
  openAssistantParams,
  queueAssistantRequest,
  subscribeAssistantRequests,
} from "./assistant-request";

describe("buildAssistantPrompt", () => {
  it("returns the trimmed prompt without context", () => {
    expect(buildAssistantPrompt({ prompt: "  Hello  " })).toBe("Hello");
  });

  it("appends labelled fenced context blocks and skips empty ones", () => {
    const text = buildAssistantPrompt({
      prompt: "Change it",
      context: [
        { label: "Draft", content: "name: x\n", language: "yaml" },
        { label: "Empty", content: "  " },
      ],
    });
    expect(text).toBe("Change it\n\nDraft:\n```yaml\nname: x\n```");
  });
});

describe("assistant request store", () => {
  it("queues, notifies, and clears only the matching request", () => {
    let calls = 0;
    const unsubscribe = subscribeAssistantRequests(() => calls++);
    const first = queueAssistantRequest({ prompt: "one" });
    const second = queueAssistantRequest({ prompt: "two" });
    expect(second.id).toBeGreaterThan(first.id);
    expect(getPendingAssistantRequest()?.text).toBe("two");
    clearAssistantRequest({ id: first.id });
    expect(getPendingAssistantRequest()?.text).toBe("two");
    clearAssistantRequest({ id: second.id });
    expect(getPendingAssistantRequest()).toBeUndefined();
    unsubscribe();
    expect(calls).toBe(3);
  });
});

describe("openAssistantParams", () => {
  it("sets the panel param and keeps the rest", () => {
    const next = openAssistantParams({ params: new URLSearchParams("a=1") });
    expect(next.get("panel")).toBe("assistant");
    expect(next.get("a")).toBe("1");
  });
});
