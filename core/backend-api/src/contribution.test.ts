import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  checkContribution,
  normalizeContribution,
  type ContributionRule,
} from "./contribution";

const bounded = { schema: z.object({ url: z.string().max(10).describe("Address") }) };

function check({
  rule,
  definition,
  method = "register",
  firstParty = false,
  times = 1,
}: {
  rule: ContributionRule;
  definition: unknown;
  method?: string;
  firstParty?: boolean;
  times?: number;
}): () => void {
  return () => {
    const seen = new Set<string>();
    for (let i = 0; i < times; i++) {
      checkContribution({
        point: { id: "demo.point", contributions: { register: rule } },
        method,
        definition,
        plugin: { pluginId: "acme" },
        firstParty,
        seen,
      });
    }
  };
}

describe("checkContribution", () => {
  it("names the methods a misspelled one could have been", () => {
    expect(check({ rule: { ids: "local" }, definition: { id: "x" }, method: "registr" })).toThrow(
      "'registr' on the extension point 'demo.point', which has no such method. Available: register.",
    );
  });

  it("refuses an empty and a missing id, and says where it belongs", () => {
    expect(check({ rule: { ids: "local" }, definition: { id: "" } })).toThrow("`id` is empty");
    expect(
      check({ rule: { ids: "local", idAt: "tool.name" }, definition: {} }),
    ).toThrow("`tool.name` is missing");
  });

  it("refuses one id twice", () => {
    expect(check({ rule: { ids: "local" }, definition: { id: "x" }, times: 2 })).toThrow(
      "registered it twice",
    );
  });

  it("holds an id to its namespace as the registry does", () => {
    const passes = (ids: Exclude<ContributionRule, "call">["ids"], id: string, firstParty = false) => {
      try {
        check({ rule: { ids }, definition: { id }, firstParty })();
        return true;
      } catch {
        return false;
      }
    };
    expect(passes("qualified", "acme.x")).toBe(true);
    expect(passes("qualified", "x")).toBe(true);
    expect(passes("qualified", "other.x")).toBe(false);
    expect(passes("local", "x")).toBe(true);
    expect(passes("local", "acme.x")).toBe(true);
    expect(passes("local", "other.x")).toBe(false);
    expect(passes("legacy", "memory")).toBe(true);
    expect(passes("legacy", "other.memory")).toBe(false);
    expect(passes("legacy", "memory", true)).toBe(true);
    expect(passes("given", "Deployment")).toBe(true);
  });

  it("accepts a further namespace the definition declares", () => {
    expect(
      check({
        rule: { ids: "qualified", namespacesAt: "aliases" },
        definition: { id: "old.x", aliases: ["old"] },
      }),
    ).not.toThrow();
  });

  it("refuses an unbounded config and one that cannot start empty", () => {
    const rule = {
      ids: "local",
      boundedConfigs: ["config"],
      startsEmptyConfigs: ["config"],
    } as const;
    expect(
      check({ rule, definition: { id: "x", config: { schema: z.object({ url: z.string() }) } } }),
    ).toThrow("url: string without .max()");
    expect(check({ rule, definition: { id: "x", config: bounded } })).toThrow(
      "required fields without a default: url",
    );
    expect(
      check({
        rule,
        definition: { id: "x", config: { schema: bounded.schema.partial() } },
      }),
    ).not.toThrow();
  });
});

describe("normalizeContribution", () => {
  const normalize = <T>({
    rule,
    definition,
    firstParty = false,
  }: {
    rule: ContributionRule;
    definition: T;
    firstParty?: boolean;
  }): T =>
    normalizeContribution({
      point: { id: "demo.point", contributions: { register: rule } },
      method: "register",
      definition,
      plugin: { pluginId: "acme" },
      firstParty,
    });

  it("hands the owner the same id for both spellings", () => {
    for (const id of ["x", "acme.x"]) {
      expect(normalize({ rule: { ids: "local" }, definition: { id } })).toEqual({ id: "x" });
      expect(normalize({ rule: { ids: "qualified" }, definition: { id } })).toEqual({
        id: "acme.x",
      });
      expect(normalize({ rule: { ids: "legacy" }, definition: { id } })).toEqual({
        id: "acme.x",
      });
    }
  });

  it("keeps the unqualified ids built-in plugins stored", () => {
    const definition = { id: "memory" };
    expect(normalize({ rule: { ids: "legacy" }, definition, firstParty: true })).toBe(definition);
    expect(normalize({ rule: { ids: "given" }, definition })).toBe(definition);
  });

  it("refuses the namespace of another plugin and says what to pass", () => {
    for (const ids of ["local", "qualified", "legacy"] as const) {
      expect(() => normalize({ rule: { ids }, definition: { id: "other.x" } })).toThrow(
        'must start with "acme."',
      );
    }
  });

  it("does not change what the contributor holds", () => {
    const kind = { id: "x", noun: "thing" };
    const definition = { kind, notify: () => {} };
    const result = normalize({ rule: { ids: "qualified", idAt: "kind.id" }, definition });
    expect(result.kind).toEqual({ id: "acme.x", noun: "thing" });
    expect(result.notify).toBe(definition.notify);
    expect(kind.id).toBe("x");
  });

  it("keeps a class instance working, private fields included", () => {
    class Engine {
      readonly id: string = "x";
      #calls = 0;
      run(): number {
        this.#calls += 1;
        return this.#calls;
      }
    }
    const result = normalize({ rule: { ids: "qualified" }, definition: new Engine() });
    expect(result.id).toBe("acme.x");
    expect([result.run(), result.run()]).toEqual([1, 2]);
  });
});
