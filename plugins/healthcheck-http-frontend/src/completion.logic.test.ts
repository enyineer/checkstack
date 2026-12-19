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

  describe("with the form's own template completion", () => {
    const host = ({ value, cursor }: { value: string; cursor: number }) => {
      const open = value.slice(0, cursor).lastIndexOf("{{");
      if (open === -1) return null;
      const start = open + 3;
      return {
        replaceStart: start,
        replaceEnd: cursor,
        items: [{ label: "environment.baseUrl", insertText: "environment.baseUrl }}" }],
      };
    };
    const both = createFlowCompletionProvider({
      read: () => ({ groups: [{ stepId: "login", variables: [{ name: "token" }] }], envNames: [] }),
      host,
    });

    it("offers environment values next to the step variables after a bare {{", () => {
      const value = "{{ e";
      const result = both({ value, cursor: value.length });
      expect(result?.items.map((item) => item.label)).toEqual(["steps.login.token", "environment.baseUrl"]);
      expect(result?.replaceStart).toBe(0);
      const applied = (index: number) =>
        `${value.slice(0, result?.replaceStart)}${result?.items[index]?.insertText}`;
      expect(applied(0)).toBe("${{ steps.login.token }}");
      expect(applied(1)).toBe("{{ environment.baseUrl }}");
    });

    it("offers only runtime references after ${{", () => {
      const value = "x/${{ ";
      expect(both({ value, cursor: value.length })?.items.map((item) => item.label)).toEqual(["steps.login.token"]);
    });

    it("works with the host alone when no variable matches", () => {
      const hostOnly = createFlowCompletionProvider({ read: () => ({ groups: [], envNames: [] }), host });
      const value = "{{ ";
      expect(hostOnly({ value, cursor: value.length })?.items.map((item) => item.label)).toEqual(["environment.baseUrl"]);
    });
  });
});
