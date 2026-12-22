import { describe, expect, it } from "bun:test";
import path from "node:path";
import {
  definePluginMetadata,
  defineResource,
  proc,
} from "@checkstack/common";
import { z } from "zod";
import type { LoadedModule } from "./contracts";
import { auditTeamScopedDeletes, auditUpdateDefaults } from "./procedures";

const metadata = definePluginMetadata({ pluginId: "acme", title: "Acme" });
const widget = defineResource(metadata, "widget", {
  label: "Widget",
  levels: { read: { description: "See widgets" }, manage: { description: "Change widgets" } },
});

const Create = z.object({ name: z.string().max(10), age: z.number().default(5) });

const base = {
  operationType: "mutation" as const,
  userType: "authenticated" as const,
  access: [widget.rules.manage],
  instanceAccess: { by: "id" as const, param: "id" },
  docs: { summary: "Test" },
  ai: { exposed: false as const, reason: "test" },
};

function contract(procedures: Record<string, unknown>): LoadedModule {
  return { contract: procedures };
}

describe("auditUpdateDefaults", () => {
  const update = (input: z.ZodObject) =>
    auditUpdateDefaults({
      module: contract({ updateWidget: proc(base).input(input).output(z.object({})) }),
    });

  it("finds the default that `.partial()` keeps, flat and in the changes object", () => {
    expect(update(Create.partial().extend({ id: z.string().max(5) }))).toEqual([
      expect.stringContaining("fills in a default for `age`"),
    ]);
    expect(
      update(z.object({ id: z.string().max(5), data: Create.partial() })),
    ).toEqual([expect.stringContaining("`data.age`")]);
  });

  it("accepts optional fields without a default", () => {
    expect(
      update(z.object({ id: z.string().max(5), age: z.number().optional() })),
    ).toEqual([]);
  });
});

describe("auditTeamScopedDeletes", () => {
  const input = z.object({ id: z.string().max(5) });

  it("asks a delete of the team-scoped object to declare it", () => {
    const [message, ...rest] = auditTeamScopedDeletes({
      module: contract({ deleteWidget: proc(base).input(input).output(z.object({})) }),
    });
    expect(rest).toEqual([]);
    expect(message).toContain("`acme.widget`");
    expect(message).toContain("deletes: {");
  });

  it("accepts a declared delete, and a delete of something inside the object", () => {
    expect(
      auditTeamScopedDeletes({
        module: contract({
          deleteWidget: proc({
            ...base,
            deletes: { resourceType: widget.type, idParam: "id" },
          })
            .input(input)
            .output(z.object({})),
          deleteWidgetNote: proc(base).input(input).output(z.object({})),
        }),
      }),
    ).toEqual([]);
  });
});

/** The platform's own contracts are held to the same rules. */
describe("the contracts of this repository", () => {
  const root = path.resolve(import.meta.dirname, "../../../..");
  const contracts = [
    ...new Bun.Glob("{core,plugins}/*-common/src/rpc-contract.ts").scanSync({ cwd: root }),
  ];

  it("fill in no defaults on update and declare every delete", async () => {
    expect(contracts.length).toBeGreaterThan(35);
    const problems: string[] = [];
    for (const file of contracts) {
      const module = (await import(path.join(root, file))) as LoadedModule;
      for (const problem of [
        ...auditUpdateDefaults({ module }),
        ...auditTeamScopedDeletes({ module }),
      ]) {
        problems.push(`${file}: ${problem}`);
      }
    }
    expect(problems).toEqual([]);
  }, 60_000);
});
