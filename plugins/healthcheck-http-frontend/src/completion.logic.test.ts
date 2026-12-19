import { describe, expect, it } from "bun:test";
import { createFlowCompletionProvider, envCompletionFields } from "./completion.logic";

const provider = createFlowCompletionProvider({
  read: () => ({
    groups: [{ stepId: "login", title: "Log in", variables: [{ name: "token", sensitive: true }] }],
    envNames: ["API_PASSWORD"],
  }),
});

const labels = (value: string) =>
  provider({ value, cursor: value.length })?.items.map((item) => item.label) ?? [];

describe("flow completion", () => {
  it("offers earlier steps' variables and the flow's secrets after ${{", () => {
    expect(labels("https://x.test/${{ ")).toEqual(["steps.login.token", "env.API_PASSWORD"]);
    expect(labels("${{ env.")).toEqual(["env.API_PASSWORD"]);
  });

  it("does nothing outside a reference", () => {
    expect(provider({ value: "https://x.test/", cursor: 15 })).toBeNull();
  });

  it("takes over a typed {{ so the pick writes ${{ ... }}", () => {
    const value = "https://x.test/{{ ste";
    const result = provider({ value, cursor: value.length });
    expect(result?.replaceStart).toBe(value.indexOf("{{"));
    expect(result?.items[0]?.insertText).toBe("${{ steps.login.token }}");
    const applied = `${value.slice(0, result?.replaceStart)}${result?.items[0]?.insertText}`;
    expect(applied).toBe("https://x.test/${{ steps.login.token }}");
  });

  it("leaves an already written ${{ alone", () => {
    const value = "${{ ste";
    const result = provider({ value, cursor: value.length });
    expect(result?.replaceStart).toBe(4);
    expect(result?.items[0]?.insertText).toBe("steps.login.token }}");
  });

  it("describes secrets without values", () => {
    expect(envCompletionFields({ envNames: ["A"] })).toEqual([
      expect.objectContaining({ path: "env.A", type: "secret" }),
    ]);
  });
});
