import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineAccessRule } from "./access-utils";
import { defineAiToolRef } from "./types";
import { proc, resolveOperationType } from "./procedure-builder";

const rule = defineAccessRule({ plugin: { pluginId: "demo" }, label: "Thing", labelPlural: "Things", resource: "thing", level: "manage", description: "Manage things" });

type OperationOf<T> = T extends {
  "~orpc": { meta: { operationType: infer Op } };
}
  ? Op
  : never;

describe("proc() operationType", () => {
  it("derives a query from a read effect", () => {
    const list = proc({
      userType: "user",
      access: [rule],
      instanceAccess: { by: "global" },
      ai: { title: "Test tool", effect: "read", description: "List things." },
    }).output(z.array(z.string()));
    const op: OperationOf<typeof list> = "query";
    expect(op).toBe("query");
    expect(list["~orpc"].meta.operationType).toBe("query");
    expect(list["~orpc"].route.method).toBe("GET");
  });

  it("derives a mutation from a mutate or destructive effect", () => {
    for (const effect of ["mutate", "destructive"] as const) {
      const write = proc({
        userType: "user",
        access: [rule],
        instanceAccess: { by: "global" },
        ai: { title: "Test tool", effect, description: "Change things." },
      }).input(z.object({ id: z.string() }));
      const op: OperationOf<typeof write> = "mutation";
      expect(op).toBe("mutation");
      expect(write["~orpc"].meta.operationType).toBe("mutation");
      expect(write["~orpc"].route.method).toBe("POST");
    }
  });

  it("keeps an explicit mutation on a read-effect POST", () => {
    const validate = proc({
      userType: "user",
      operationType: "mutation",
      access: [rule],
      instanceAccess: { by: "global" },
      ai: { title: "Test tool", effect: "read", description: "Validate a draft." },
    });
    const op: OperationOf<typeof validate> = "mutation";
    expect(op).toBe("mutation");
    expect(validate["~orpc"].meta.operationType).toBe("mutation");
  });

  it("requires the operation where there is no effect to derive it from", () => {
    const excluded = proc({
      userType: "user",
      operationType: "query",
      access: [rule],
      instanceAccess: { by: "global" },
      docs: { summary: "Dump internals" },
      ai: { exclude: "Operational detail, not for agents." },
    });
    expect(excluded["~orpc"].meta.operationType).toBe("query");

    const covered = proc({
      userType: "user",
      operationType: "mutation",
      access: [rule],
      instanceAccess: { by: "global" },
      docs: { summary: "Create via the workflow" },
      ai: { handTool: defineAiToolRef({ plugin: { pluginId: "demo" }, id: "propose" }) },
    });
    expect(covered["~orpc"].meta.operationType).toBe("mutation");

    const service = proc({
      userType: "service",
      operationType: "query",
      access: [],
      docs: { summary: "Internal read" },
    });
    expect(service["~orpc"].meta.operationType).toBe("query");
  });

  it("rejects a hand-set operation where the effect decides it (compile time)", () => {
    // Never invoked: these only have to fail the type check.
    const neverCalled = () => {
      // @ts-expect-error a mutate effect always means a mutation: do not hand-set it
      proc({
        userType: "user",
        access: [rule],
        instanceAccess: { by: "global" },
        operationType: "mutation",
        ai: { title: "Test tool", effect: "mutate", description: "Change things." },
      });
      // @ts-expect-error an excluded procedure must say what it is
      proc({
        userType: "user",
        access: [rule],
        instanceAccess: { by: "global" },
        docs: { summary: "x" },
        ai: { exclude: "Not for agents, reason given." },
      });
    };
    expect(typeof neverCalled).toBe("function");
  });

  it("throws at runtime when nothing decides the operation", () => {
    expect(() =>
      resolveOperationType({ ai: { exclude: "reason" } } as never),
    ).toThrow(/operationType/);
  });
});
