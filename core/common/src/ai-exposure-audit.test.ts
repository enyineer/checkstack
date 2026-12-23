import { describe, expect, it } from "bun:test";
import { defineAiToolRef } from "./types";
import {
  auditContractAiExposure,
  auditProcedureAiExposure,
} from "./ai-exposure-audit";

describe("auditProcedureAiExposure", () => {
  it("ignores service and anonymous procedures", () => {
    expect(auditProcedureAiExposure({ meta: { userType: "service" } })).toEqual(
      [],
    );
    expect(
      auditProcedureAiExposure({ meta: { userType: "anonymous" } }),
    ).toEqual([]);
  });

  it("accepts a valid exposure", () => {
    expect(
      auditProcedureAiExposure({
        meta: {
          userType: "user",
          ai: {
            label: "List things",
            effect: "read",
            description: "Lists things.",
            transports: ["chat", "mcp"],
          },
        },
      }),
    ).toEqual([]);
  });

  it("flags empty description and bad effect", () => {
    const problems = auditProcedureAiExposure({
      meta: {
        userType: "user",
        ai: { label: "X", effect: "write", description: " " } as never,
      },
    });
    expect(problems).toHaveLength(2);
  });

  it("requires a non-empty exclude reason and a handTool ref", () => {
    expect(
      auditProcedureAiExposure({
        meta: { userType: "user", ai: { exclude: "" } },
      }),
    ).toHaveLength(1);
    expect(
      auditProcedureAiExposure({
        meta: { userType: "user", ai: { exclude: "Returns a signing key." } },
      }),
    ).toEqual([]);
    expect(
      auditProcedureAiExposure({
        meta: { userType: "user", ai: { handTool: {} as never } },
      }),
    ).toHaveLength(1);
    expect(
      auditProcedureAiExposure({
        meta: {
          userType: "user",
          ai: { handTool: defineAiToolRef({ plugin: { pluginId: "demo" }, id: "propose" }) },
        },
      }),
    ).toEqual([]);
  });

  it("flags invalid transports", () => {
    expect(
      auditProcedureAiExposure({
        meta: {
          userType: "user",
          ai: { label: "X", effect: "read", description: "x", transports: [] },
        },
      }),
    ).toHaveLength(1);
  });
});

describe("auditContractAiExposure", () => {
  it("reports one gap per offending procedure", () => {
    const gaps = auditContractAiExposure({
      procedures: new Map([
        [
          "a",
          {
            userType: "user",
            operationType: "query",
            ai: { label: "X", effect: "read", description: "" },
          },
        ],
        [
          "b",
          {
            userType: "user",
            operationType: "query",
            ai: { label: "X", effect: "read", description: "ok" },
          },
        ],
        ["c", { userType: "service", operationType: "query" }],
      ]),
    });
    expect(gaps.map((g) => g.procedure)).toEqual(["a"]);
  });

  it("flags a tool without a human title", () => {
    const problems = auditProcedureAiExposure({
      meta: {
        userType: "user",
        ai: { label: " ", effect: "read", description: "Lists things." },
      },
    });
    expect(problems.some((p) => p.includes("ai.label"))).toBe(true);
  });

  it("flags a mutate effect on a query procedure", () => {
    const gaps = auditContractAiExposure({
      procedures: new Map([
        [
          "a",
          {
            userType: "user",
            operationType: "query",
            ai: { label: "X", effect: "mutate", description: "ok" },
          },
        ],
      ]),
    });
    expect(gaps).toHaveLength(1);
  });
});
