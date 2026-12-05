import { describe, it, expect } from "bun:test";
import { projectCreatedSourceForModel } from "./ai-projections";

describe("projectCreatedSourceForModel", () => {
  it("redacts the webhook secret and push token but keeps the rest", () => {
    const out = projectCreatedSourceForModel({
      id: "src1",
      name: "n",
      webhook: { path: "/hook/abc", secret: "super-secret" },
      push: { token: "tok-123", endpoints: [{ path: "/p" }] },
    }) as {
      id: string;
      webhook: { path: string; secret: string };
      push: { token: string; endpoints: unknown[] };
    };
    expect(out.id).toBe("src1");
    expect(out.webhook.path).toBe("/hook/abc");
    expect(JSON.stringify(out)).not.toContain("super-secret");
    expect(JSON.stringify(out)).not.toContain("tok-123");
    expect(out.push.endpoints.length).toBe(1);
  });

  it("passes a source without credentials through", () => {
    const out = projectCreatedSourceForModel({ id: "x" });
    expect(out).toEqual({ id: "x" });
    expect(projectCreatedSourceForModel(null)).toBe(null);
  });
});
